# EZVIZ Camera Wall

A Home Assistant dashboard card for live camera entities. See every view at once, select one to listen, or open it without starting a second player.

[![Open in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=thanhduy1706&repository=ezviz-camera-wall&category=plugin)
[![Release](https://img.shields.io/github/v/release/thanhduy1706/ezviz-camera-wall)](https://github.com/thanhduy1706/ezviz-camera-wall/releases/latest)

![Desktop camera wall with four illustrated feeds; Courtyard is selected and shows zoom controls.](docs/images/wall.png)

*Desktop wall · The card is running in Chromium with four synthetic camera feeds. All scenes are illustrations, not footage.*

[Installation](#install) · [Example YAML](#your-first-wall) · [Viewer controls](#viewer-controls) · [Playback & privacy](#playback--privacy)

## Install

**Before you start:** check that your camera plays in Home Assistant’s built-in Picture entity card. Camera Wall uses that entity; it does not need a separate EZVIZ login.

1. Open the **HACS** link above. To add it manually instead, go to HACS → ⋮ → **Custom repositories**, enter `https://github.com/thanhduy1706/ezviz-camera-wall` and choose **Dashboard**.
2. Download **EZVIZ Camera Wall** in HACS and reload your browser.
3. Add the card to your dashboard using the example below.

<details>
<summary>Install without HACS</summary>

Download [`ezviz-camera-wall.js`](https://github.com/thanhduy1706/ezviz-camera-wall/releases/latest/download/ezviz-camera-wall.js) into `/config/www/`. Under **Settings → Dashboards → Resources** (advanced mode), add `/local/ezviz-camera-wall.js` as a **JavaScript module**. Reload your browser. Choose this method **instead of** HACS, not alongside it.

</details>

## Your first wall

Edit a dashboard, add a **Manual** card and paste this example. Replace both entity IDs with live camera entities from your own installation. A dedicated panel view gives the grid the most room.

```yaml
type: custom:ezviz-camera-wall
ui:
  grid_gap: 6
cards:
  - entity: camera.front_door
    name: Front door
    camera_view: live
    accent: "#a7ccf0"
  - entity: camera.garden
    name: Garden
    camera_view: live
```

| Option | Scope | Behavior |
| --- | --- | --- |
| `grid_columns` | `ui` | Fix the number of columns; omit for automatic layout. |
| `auto_reload_seconds` | `ui` | Staggered player refresh; default `600`, set `0` to disable. A selected audible player is preserved. |
| `accent` | Camera | Six-digit hex selection color. Unselected tiles stay neutral. |
| `ptz_buttons` | Camera | Optional mapping of `up`, `down`, `left`, `right` to existing directional HA button entities. Omit for fixed cameras. |

## Viewer controls

![Expanded Courtyard tile in a landscape touch viewport, with previous, next, snapshot and close controls.](docs/images/viewer.png)

*Expanded viewer · The same illustrated feed in a landscape touch viewport. The wall is dimmed and does not receive taps until you close the viewer.*

| Action | Where to find it |
| --- | --- |
| Listen to one camera | Select its tile. Select it again to mute. |
| Save a PNG | On desktop, use the camera icon on the tile. On touch screens, open the viewer and use the camera icon in its bottom toolbar. |
| Inspect another view | Use the arrows in the viewer toolbar. Zoom and pan to inspect detail, or hide the controls for an unobstructed view. |
| Recover a stalled feed | Choose **Retry** on that tile without refreshing the whole wall. |

## Playback & privacy

- **PNG means lossless capture of the decoded frame**, not a higher-resolution still from the sensor. The download is generated in your browser. Zoom does not add pixels; the card does not upload snapshots.
- Check the same entity in Home Assistant’s native **Picture entity** card first. The camera integration provides the stream, codec and audio; this card does not discover cameras or add an audio track.
- If the card type is unknown, check the resource URL and reload. If only one camera is blank, try **Retry** on that tile. PiP, audio and frame capture depend on browser support and access to the video element.

## Development

The release asset is the JavaScript module in this repository; no bundler is needed. Run the Chromium UI suite with synthetic camera elements:

```sh
python -m pip install playwright==1.60.0
python -m playwright install chromium
python -m unittest discover -s tests -v
```

Tests cover desktop and touch controls, PNG downloads, viewer isolation, audio selection, player reuse and refresh timing. They do not certify a specific camera model or replace a live Home Assistant test.

Unofficial community project, not affiliated with EZVIZ or Home Assistant. Outline icons from [Heroicons](https://github.com/tailwindlabs/heroicons) (MIT); their license is included in the distributed module.