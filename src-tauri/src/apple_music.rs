use crate::ytdlp::{InspectedMedia, PlaylistEntryInfo};
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct AppleMusicTrackMeta {
    pub title: String,
    pub uploader: String,
    pub duration: Option<f64>,
    pub thumbnail: Option<String>,
}

/// Parses Apple Music web URLs (`music.apple.com` / `itunes.apple.com`).
/// Returns `(kind, id, storefront)` where `kind` is `"track"` or `"album"`.
/// - `https://music.apple.com/us/album/some-album/1440857781?i=1440857786` -> `("track", "1440857786", "us")`
/// - `https://music.apple.com/us/song/some-song/1440857786` -> `("track", "1440857786", "us")`
/// - `https://music.apple.com/us/album/some-album/1440857781` -> `("album", "1440857781", "us")`
pub fn parse_apple_music_url(raw: &str) -> Option<(String, String, String)> {
    let trimmed = raw.trim();
    let low = trimmed.to_ascii_lowercase();
    if !low.contains("music.apple.com/") && !low.contains("itunes.apple.com/") {
        return None;
    }

    let without_scheme = trimmed.split("://").nth(1).unwrap_or(trimmed);
    let mut split_q = without_scheme.splitn(2, '?');
    let path_part = split_q.next().unwrap_or("");
    let query_part = split_q
        .next()
        .unwrap_or("")
        .split('#')
        .next()
        .unwrap_or("");

    // Check for `?i=<trackId>` query parameter (specific track inside an album URL)
    let mut track_id_param: Option<String> = None;
    for pair in query_part.split('&') {
        if let Some(val) = pair.strip_prefix("i=") {
            let digits = val.trim();
            if !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit()) {
                track_id_param = Some(digits.to_string());
            }
        }
    }

    let segments: Vec<&str> = path_part.split('/').filter(|s| !s.is_empty()).collect();
    if segments.len() < 3 {
        return None;
    }

    // Determine optional 2-letter storefront (e.g. "us", "gb", "au", "jp")
    let storefront = if segments.len() >= 2 && segments[1].len() == 2 && segments[1].chars().all(|c| c.is_ascii_alphabetic()) {
        segments[1].to_ascii_lowercase()
    } else {
        "us".to_string()
    };

    let mut kind_seg: Option<&str> = None;
    for seg in &segments[1..] {
        let s = seg.to_ascii_lowercase();
        if s == "album" || s == "song" {
            kind_seg = Some(if s == "song" { "track" } else { "album" });
            break;
        }
    }

    let kind_from_path = kind_seg?;
    if let Some(tid) = track_id_param {
        return Some(("track".to_string(), tid, storefront));
    }

    // Last numeric segment (or `id123456`) is the Apple catalog ID
    for seg in segments.iter().rev() {
        let cleaned = seg.strip_prefix("id").unwrap_or(seg);
        if !cleaned.is_empty() && cleaned.chars().all(|c| c.is_ascii_digit()) {
            return Some((kind_from_path.to_string(), cleaned.to_string(), storefront));
        }
    }

    None
}

pub fn is_apple_music_url(url: &str) -> bool {
    parse_apple_music_url(url).is_some()
}

fn upscale_artwork(url: Option<&str>) -> Option<String> {
    url.filter(|s| !s.is_empty())
        .map(|s| s.replace("100x100bb", "600x600bb").replace("60x60bb", "600x600bb"))
}

pub fn parse_itunes_lookup_response(
    kind: &str,
    id: &str,
    storefront: &str,
    root: &serde_json::Value,
) -> Result<InspectedMedia, String> {
    let results = root
        .get("results")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "Apple Music lookup returned no results.".to_string())?;

    if results.is_empty() {
        return Err("No matching track or album found in Apple Music catalog.".to_string());
    }

    if kind == "track" {
        let item = results
            .iter()
            .find(|r| r.get("wrapperType").and_then(|v| v.as_str()) == Some("track"))
            .unwrap_or(&results[0]);

        let track_name = item
            .get("trackName")
            .and_then(|v| v.as_str())
            .unwrap_or("Apple Music Track")
            .trim();
        let artist = item
            .get("artistName")
            .and_then(|v| v.as_str())
            .unwrap_or("Apple Music")
            .trim();
        let duration = item
            .get("trackTimeMillis")
            .and_then(|v| v.as_f64())
            .map(|ms| ms / 1000.0);
        let thumb = upscale_artwork(
            item.get("artworkUrl100")
                .or_else(|| item.get("artworkUrl60"))
                .and_then(|v| v.as_str()),
        );
        let canonical_url = item
            .get("trackViewUrl")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| format!("https://music.apple.com/{storefront}/song/{id}"));

        let full_title = if !artist.is_empty()
            && artist != "Apple Music"
            && !track_name.to_ascii_lowercase().contains(&artist.to_ascii_lowercase())
        {
            format!("{artist} - {track_name}")
        } else {
            track_name.to_string()
        };

        return Ok(InspectedMedia {
            kind: "video".to_string(),
            id: id.to_string(),
            url: canonical_url,
            title: full_title,
            uploader: artist.to_string(),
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

    // Album
    let collection = results
        .iter()
        .find(|r| r.get("wrapperType").and_then(|v| v.as_str()) == Some("collection"))
        .unwrap_or(&results[0]);
    let album_title = collection
        .get("collectionName")
        .and_then(|v| v.as_str())
        .unwrap_or("Apple Music Album")
        .trim()
        .to_string();
    let album_artist = collection
        .get("artistName")
        .and_then(|v| v.as_str())
        .unwrap_or("Apple Music")
        .trim()
        .to_string();
    let album_thumb = upscale_artwork(
        collection
            .get("artworkUrl100")
            .or_else(|| collection.get("artworkUrl60"))
            .and_then(|v| v.as_str()),
    );
    let canonical_url = collection
        .get("collectionViewUrl")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .unwrap_or_else(|| format!("https://music.apple.com/{storefront}/album/{id}"));

    let mut entries = Vec::new();
    for item in results {
        if item.get("wrapperType").and_then(|v| v.as_str()) != Some("track") {
            continue;
        }
        let tid = item
            .get("trackId")
            .and_then(|v| v.as_u64())
            .map(|n| n.to_string())
            .unwrap_or_default();
        if tid.is_empty() {
            continue;
        }
        let t_name = item
            .get("trackName")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled Track")
            .trim();
        let t_artist = item
            .get("artistName")
            .and_then(|v| v.as_str())
            .unwrap_or(&album_artist)
            .trim();
        let entry_url = format!("https://music.apple.com/{storefront}/song/{tid}");
        let display_title = if !t_artist.is_empty() {
            format!("{t_artist} - {t_name}")
        } else {
            t_name.to_string()
        };
        entries.push(PlaylistEntryInfo {
            index: entries.len() + 1,
            id: tid,
            url: entry_url,
            title: display_title,
            duration: item
                .get("trackTimeMillis")
                .and_then(|v| v.as_f64())
                .map(|ms| ms / 1000.0),
            thumbnail: upscale_artwork(item.get("artworkUrl100").and_then(|v| v.as_str()))
                .or_else(|| album_thumb.clone()),
            uploader: Some(t_artist.to_string()),
        });
    }

    if entries.is_empty() {
        return Err("No tracks found in this Apple Music album.".to_string());
    }

    Ok(InspectedMedia {
        kind: "playlist".to_string(),
        id: id.to_string(),
        url: canonical_url,
        title: album_title,
        uploader: album_artist,
        duration: None,
        thumbnail: album_thumb,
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

pub async fn inspect_apple_music_url(url: &str) -> Result<InspectedMedia, String> {
    let (kind, id, storefront) = parse_apple_music_url(url).ok_or_else(|| {
        "Unsupported Apple Music URL. Paste a public Apple Music song or album link.".to_string()
    })?;

    let client = reqwest::Client::builder()
        .user_agent("YT-Studio/0.1")
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let lookup_url = if kind == "album" {
        format!("https://itunes.apple.com/lookup?id={id}&country={storefront}&entity=song&limit=200")
    } else {
        format!("https://itunes.apple.com/lookup?id={id}&country={storefront}")
    };

    let resp = client
        .get(&lookup_url)
        .send()
        .await
        .map_err(|e| format!("Failed contacting Apple Music catalog: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Apple Music lookup returned HTTP {}.", resp.status()));
    }

    let body = resp
        .text()
        .await
        .map_err(|e| format!("Failed reading Apple Music response: {e}"))?;
    let root: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| format!("Failed parsing Apple Music metadata: {e}"))?;

    parse_itunes_lookup_response(&kind, &id, &storefront, &root)
}

pub async fn resolve_apple_music_download_target(
    url: &str,
    existing_title: Option<&str>,
) -> Result<(String, Option<AppleMusicTrackMeta>), String> {
    let (kind, _, _) =
        parse_apple_music_url(url).ok_or_else(|| "Invalid Apple Music link.".to_string())?;
    if kind != "track" {
        return Err("Click INSPECT on an Apple Music album to queue its tracks.".to_string());
    }

    if let Some(t) = existing_title
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.starts_with("http"))
    {
        return Ok((format!("ytsearch1:{t} official audio"), None));
    }

    let media = inspect_apple_music_url(url).await?;
    let query = format!("ytsearch1:{} official audio", media.title);
    let meta = AppleMusicTrackMeta {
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
    fn parses_apple_music_song_and_album_urls() {
        assert_eq!(
            parse_apple_music_url("https://music.apple.com/us/album/never-gonna/1440857781?i=1440857786"),
            Some(("track".to_string(), "1440857786".to_string(), "us".to_string()))
        );
        assert_eq!(
            parse_apple_music_url("https://music.apple.com/au/song/track-name/1234567890"),
            Some(("track".to_string(), "1234567890".to_string(), "au".to_string()))
        );
        assert_eq!(
            parse_apple_music_url("https://music.apple.com/gb/album/discovery/697194953"),
            Some(("album".to_string(), "697194953".to_string(), "gb".to_string()))
        );
        assert_eq!(parse_apple_music_url("https://youtu.be/dQw4w9WgXcQ"), None);
    }

    #[test]
    fn parses_itunes_lookup_track_and_album() {
        let track_json = serde_json::json!({
            "results": [{
                "wrapperType": "track",
                "trackId": 1440857786u64,
                "trackName": "One More Time",
                "artistName": "Daft Punk",
                "trackTimeMillis": 320357.0,
                "artworkUrl100": "https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg"
            }]
        });
        let media = parse_itunes_lookup_response("track", "1440857786", "us", &track_json).unwrap();
        assert_eq!(media.kind, "video");
        assert_eq!(media.title, "Daft Punk - One More Time");
        assert_eq!(
            media.thumbnail.as_deref(),
            Some("https://is1-ssl.mzstatic.com/image/thumb/600x600bb.jpg")
        );

        let album_json = serde_json::json!({
            "results": [
                {
                    "wrapperType": "collection",
                    "collectionName": "Discovery",
                    "artistName": "Daft Punk",
                    "artworkUrl100": "https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg"
                },
                {
                    "wrapperType": "track",
                    "trackId": 111u64,
                    "trackName": "One More Time",
                    "artistName": "Daft Punk",
                    "trackTimeMillis": 320000.0
                },
                {
                    "wrapperType": "track",
                    "trackId": 222u64,
                    "trackName": "Aerodynamic",
                    "artistName": "Daft Punk",
                    "trackTimeMillis": 212000.0
                }
            ]
        });
        let album = parse_itunes_lookup_response("album", "697194953", "us", &album_json).unwrap();
        assert_eq!(album.kind, "playlist");
        assert_eq!(album.entries.len(), 2);
        assert_eq!(album.entries[0].title, "Daft Punk - One More Time");
        assert_eq!(album.entries[1].url, "https://music.apple.com/us/song/222");
    }
}
