use crate::ytdlp::{InspectedMedia, PlaylistEntryInfo};
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct SpotifyTrackMeta {
    pub title: String,
    pub uploader: String,
    pub duration: Option<f64>,
    pub thumbnail: Option<String>,
}

/// Parses standard Spotify web URLs (including /intl-xx/ prefixes) and spotify: URIs.
/// Returns (kind, id) where kind is "track", "album", or "playlist".
pub fn parse_spotify_url(raw: &str) -> Option<(String, String)> {
    let trimmed = raw.trim();

    // Handle spotify:track:<id> / spotify:album:<id> / spotify:playlist:<id>
    if let Some(rest) = trimmed.strip_prefix("spotify:") {
        let mut parts = rest.split(':');
        let kind = parts.next()?.to_ascii_lowercase();
        let id = parts.next()?.split(['?', '#']).next()?.trim();
        if matches!(kind.as_str(), "track" | "album" | "playlist") && !id.is_empty() {
            return Some((kind, id.to_string()));
        }
        return None;
    }

    let low = trimmed.to_ascii_lowercase();
    if !low.contains("open.spotify.com/") {
        return None;
    }

    let path = trimmed
        .split("://")
        .nth(1)
        .unwrap_or(trimmed)
        .split(['?', '#'])
        .next()
        .unwrap_or("");

    let segments: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    // segments[0] is "open.spotify.com"; optional "intl-xx" or "embed" may follow
    for i in 1..segments.len().saturating_sub(1) {
        let kind = segments[i].to_ascii_lowercase();
        if matches!(kind.as_str(), "track" | "album" | "playlist") {
            let id = segments[i + 1].trim();
            if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric()) {
                return Some((kind, id.to_string()));
            }
        }
    }
    None
}

pub fn is_spotify_url(url: &str) -> bool {
    parse_spotify_url(url).is_some()
}

fn clean_spaces(s: &str) -> String {
    s.replace('\u{00a0}', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_next_data_json(html: &str) -> Option<serde_json::Value> {
    let marker = "<script id=\"__NEXT_DATA__\" type=\"application/json\">";
    let start = html.find(marker)? + marker.len();
    let rest = &html[start..];
    let end = rest.find("</script>")?;
    serde_json::from_str(&rest[..end]).ok()
}

fn extract_cover_art(entity: &serde_json::Value) -> Option<String> {
    if let Some(arr) = entity
        .pointer("/visualIdentity/image")
        .and_then(|v| v.as_array())
    {
        // Pick widest image
        if let Some(url) = arr
            .iter()
            .max_by_key(|img| img.get("maxWidth").and_then(|w| w.as_u64()).unwrap_or(0))
            .and_then(|img| img.get("url"))
            .and_then(|u| u.as_str())
        {
            if !url.is_empty() {
                return Some(url.to_string());
            }
        }
    }
    if let Some(arr) = entity
        .pointer("/coverArt/sources")
        .and_then(|v| v.as_array())
    {
        if let Some(url) = arr
            .iter()
            .max_by_key(|img| img.get("width").and_then(|w| w.as_u64()).unwrap_or(0))
            .and_then(|img| img.get("url"))
            .and_then(|u| u.as_str())
        {
            if !url.is_empty() {
                return Some(url.to_string());
            }
        }
    }
    None
}

fn parse_entity_to_media(
    kind: &str,
    id: &str,
    entity: &serde_json::Value,
    fallback_thumb: Option<String>,
) -> Result<InspectedMedia, String> {
    let canonical_url = format!("https://open.spotify.com/{kind}/{id}");
    let thumb = extract_cover_art(entity).or(fallback_thumb);

    if kind == "track" {
        let name = clean_spaces(
            entity
                .get("name")
                .or_else(|| entity.get("title"))
                .and_then(|v| v.as_str())
                .unwrap_or("Spotify Track"),
        );
        let artists = entity
            .get("artists")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                    .map(clean_spaces)
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .filter(|s| !s.is_empty())
            .or_else(|| {
                entity
                    .get("subtitle")
                    .and_then(|v| v.as_str())
                    .map(clean_spaces)
                    .filter(|s| !s.is_empty())
            })
            .unwrap_or_else(|| "Spotify".to_string());

        let duration = entity
            .get("duration")
            .and_then(|v| v.as_f64())
            .map(|ms| ms / 1000.0);

        let full_title = if artists != "Spotify" && !name.to_ascii_lowercase().contains(&artists.to_ascii_lowercase()) {
            format!("{artists} - {name}")
        } else {
            name
        };

        return Ok(InspectedMedia {
            kind: "video".to_string(),
            id: id.to_string(),
            url: canonical_url,
            title: full_title,
            uploader: artists,
            duration,
            thumbnail: thumb,
            upload_date: None,
            view_count: None,
            is_live: false,
            available_heights: Vec::new(),
            video_streams: Vec::new(),
            audio_streams: Vec::new(),
            chapters: Vec::new(),
            subtitle_langs: Vec::new(),
            entries: Vec::new(),
        });
    }

    // Album or Playlist
    let title = clean_spaces(
        entity
            .get("name")
            .or_else(|| entity.get("title"))
            .and_then(|v| v.as_str())
            .unwrap_or(if kind == "album" { "Spotify Album" } else { "Spotify Playlist" }),
    );
    let uploader = entity
        .get("subtitle")
        .and_then(|v| v.as_str())
        .map(clean_spaces)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Spotify".to_string());

    let mut entries = Vec::new();
    if let Some(list) = entity.get("trackList").and_then(|v| v.as_array()) {
        for (i, item) in list.iter().enumerate() {
            let t_name = clean_spaces(
                item.get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Untitled Track"),
            );
            let t_artist = clean_spaces(
                item.get("subtitle")
                    .and_then(|v| v.as_str())
                    .unwrap_or(""),
            );
            let uri = item.get("uri").and_then(|v| v.as_str()).unwrap_or("");
            let tid = uri
                .strip_prefix("spotify:track:")
                .unwrap_or("")
                .trim()
                .to_string();
            let entry_url = if !tid.is_empty() {
                format!("https://open.spotify.com/track/{tid}")
            } else {
                continue;
            };
            let display_title = if !t_artist.is_empty() {
                format!("{t_artist} - {t_name}")
            } else {
                t_name
            };
            entries.push(PlaylistEntryInfo {
                index: i + 1,
                id: tid,
                url: entry_url,
                title: display_title,
                duration: item
                    .get("duration")
                    .and_then(|v| v.as_f64())
                    .map(|ms| ms / 1000.0),
                thumbnail: thumb.clone(),
                uploader: if t_artist.is_empty() {
                    Some(uploader.clone())
                } else {
                    Some(t_artist)
                },
            });
        }
    }

    if entries.is_empty() {
        return Err("No public tracks found in this Spotify album or playlist. Make sure it is set to Public.".to_string());
    }

    Ok(InspectedMedia {
        kind: "playlist".to_string(),
        id: id.to_string(),
        url: canonical_url,
        title,
        uploader,
        duration: None,
        thumbnail: thumb,
        upload_date: None,
        view_count: None,
        is_live: false,
        available_heights: Vec::new(),
        video_streams: Vec::new(),
        audio_streams: Vec::new(),
        chapters: Vec::new(),
        subtitle_langs: Vec::new(),
        entries,
    })
}

pub async fn inspect_spotify_url(url: &str) -> Result<InspectedMedia, String> {
    let (kind, id) = parse_spotify_url(url)
        .ok_or_else(|| "Unsupported Spotify URL. Paste a public Spotify track, album, or playlist link.".to_string())?;

    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let embed_url = format!("https://open.spotify.com/embed/{kind}/{id}");
    let resp = client
        .get(&embed_url)
        .send()
        .await
        .map_err(|e| format!("Failed contacting Spotify: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Spotify returned HTTP {} — make sure the {kind} is public.",
            resp.status()
        ));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| format!("Failed reading Spotify response: {e}"))?;

    let next_data = extract_next_data_json(&html)
        .ok_or_else(|| "Could not parse public Spotify embed metadata.".to_string())?;

    let entity = next_data
        .pointer("/props/pageProps/state/data/entity")
        .ok_or_else(|| "Spotify metadata did not contain track or playlist data.".to_string())?;

    // Optional oEmbed thumbnail fallback if cover art wasn't in visualIdentity
    let mut fallback_thumb = None;
    if extract_cover_art(entity).is_none() {
        let oembed_url = format!(
            "https://open.spotify.com/oembed?url=https://open.spotify.com/{kind}/{id}"
        );
        if let Ok(r) = client.get(&oembed_url).send().await {
            if let Some(v) = r
                .text()
                .await
                .ok()
                .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            {
                fallback_thumb = v
                    .get("thumbnail_url")
                    .and_then(|t| t.as_str())
                    .map(str::to_string);
            }
        }
    }

    parse_entity_to_media(&kind, &id, entity, fallback_thumb)
}

/// Resolves a Spotify track URL into a yt-dlp YouTube search target (`ytsearch1:...`)
/// plus optional updated metadata when the job was enqueued from a raw URL.
pub async fn resolve_spotify_download_target(
    url: &str,
    existing_title: Option<&str>,
) -> Result<(String, Option<SpotifyTrackMeta>), String> {
    let (kind, _) = parse_spotify_url(url)
        .ok_or_else(|| "Invalid Spotify link.".to_string())?;
    if kind != "track" {
        return Err("Click INSPECT on a Spotify album or playlist to queue its tracks.".to_string());
    }

    // If we already have a clean "Artist - Track" title (e.g. from Inspect / Playlist), skip extra fetch
    if let Some(t) = existing_title
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.starts_with("http") && !s.starts_with("spotify:"))
    {
        return Ok((format!("ytsearch1:{t} official audio"), None));
    }

    let media = inspect_spotify_url(url).await?;
    let query = format!("ytsearch1:{} official audio", media.title);
    let meta = SpotifyTrackMeta {
        title: media.title,
        uploader: media.uploader,
        duration: media.duration,
        thumbnail: media.thumbnail,
    };
    Ok((query, Some(meta)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_standard_intl_and_uri_spotify_links() {
        assert_eq!(
            parse_spotify_url("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc123"),
            Some(("track".to_string(), "4cOdK2wGLETKBW3PvgPWqT".to_string()))
        );
        assert_eq!(
            parse_spotify_url("https://open.spotify.com/intl-en/album/4aawyAB9vmqN3uQ7FjRGTy"),
            Some(("album".to_string(), "4aawyAB9vmqN3uQ7FjRGTy".to_string()))
        );
        assert_eq!(
            parse_spotify_url("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"),
            Some(("playlist".to_string(), "37i9dQZF1DXcBWIGoYBM5M".to_string()))
        );
        assert_eq!(
            parse_spotify_url("spotify:track:4cOdK2wGLETKBW3PvgPWqT"),
            Some(("track".to_string(), "4cOdK2wGLETKBW3PvgPWqT".to_string()))
        );
        assert_eq!(parse_spotify_url("https://youtu.be/dQw4w9WgXcQ"), None);
    }

    #[test]
    fn parses_embed_entity_json_for_track_and_album() {
        let track_entity = serde_json::json!({
            "name": "Never Gonna Give You Up",
            "artists": [{"name": "Rick Astley"}],
            "duration": 213573
        });
        let media = parse_entity_to_media("track", "4cOdK2wGLETKBW3PvgPWqT", &track_entity, None).unwrap();
        assert_eq!(media.kind, "video");
        assert_eq!(media.title, "Rick Astley - Never Gonna Give You Up");
        assert_eq!(media.uploader, "Rick Astley");
        assert!((media.duration.unwrap() - 213.573).abs() < 0.01);

        let album_entity = serde_json::json!({
            "name": "Global Warming",
            "subtitle": "Pitbull",
            "trackList": [
                {
                    "uri": "spotify:track:6OmhkSOpvYBokMKQxpIGx2",
                    "title": "Global Warming",
                    "subtitle": "Pitbull,\u{00a0}Sensato",
                    "duration": 85400
                }
            ]
        });
        let album = parse_entity_to_media("album", "4aawyAB9vmqN3uQ7FjRGTy", &album_entity, None).unwrap();
        assert_eq!(album.kind, "playlist");
        assert_eq!(album.entries.len(), 1);
        assert_eq!(album.entries[0].title, "Pitbull, Sensato - Global Warming");
        assert_eq!(album.entries[0].url, "https://open.spotify.com/track/6OmhkSOpvYBokMKQxpIGx2");
    }
}
