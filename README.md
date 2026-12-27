# Hideout Lights

Your own control page for the Hideout Govee lights. It runs on the Hideout MacBook.

## Lights
| Model | Light | How it's controlled |
|---|---|---|
| H60A1 | Ceiling lights | Local (instant) |
| H7057 ×4 | Flood kit 1–4 (4 floods each) | Local (instant) |
| H7070 | Projector | Local (instant) |
| H7020 | String lights | Local (instant) |
| H61A8 | Neon rope | Local (instant) |

## Set up the Hideout Mac (once)
1. Install Node.js if it isn't there: the LTS version from nodejs.org.
2. Unzip this folder anywhere (Downloads is fine) and **double-click `install.command`**.
   The first time, macOS may say it can't check the file: right-click it → **Open** → **Open**.
3. It asks for your Govee API key and a PIN if they aren't saved yet, copies the program to **~/HideoutLights**, and from then on
   the Mac starts it by itself (also after a restart), restarts it if it stops, and stays awake while it runs.
4. If macOS asks whether **node** may find devices on your local network, click **Allow**.

Open it: on the Mac **http://localhost:8080**, on phones on the HIDEOUT Wi-Fi **http://Francos-MacBook-Pro-2.local:8080**
(or the number address the installer shows). Enter the PIN once per phone; Share → Add to Home Screen.

## Updating
**Automatic:** every 10 minutes the Mac checks github.com/ging77/hideout-lights. When there's a new version it installs it by itself,
keeps your positions, scenes and settings, and restarts. Nothing to do on the Mac. **All lights → Check for update** does it straight away.
**By hand:** All lights → **Update from file…** and pick a Hideout Lights zip. The files replaced by an update are kept in
`~/HideoutLights/previous-version`. **Restart** restarts the program if something looks stuck.

## Stop it running automatically
In Terminal: `launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/mt.hideout.lights.plist` (double-click install.command again to turn it back on).
Log: `~/HideoutLights/lights.log`.

`start.sh` only shows the lights named in its ONLY line (names as in the Govee app). Edit that line if you rename or add lights.
Your 3D positions (layout.json), your scenes (myscenes.json) and music settings stay in ~/HideoutLights.

## If some lights don't show up
- In the Govee app, switch on **LAN Control** for each light.
- Or give their addresses: `GOVEE_IPS=192.168.1.20,192.168.1.21 sh start.sh`
- Diagnostics (from the Mac): http://localhost:8080/api/diag

## Keep the MacBook on
System Settings → Battery/Energy: stop the Mac sleeping while it's plugged in.

## The page
`public/index.html` is the **Hideout toolbox**, the same page as the online one: `app.js`, `garden.json` and `map-data.js` are the toolbox's own files.
`local-data.js` keeps its map on this Mac (`toolbox.json`) and `local.js` adds the real lights (each light: Position, Colour, Effects, Music, and the settings Govee lists only for that model; all lights, scenes and music in the ⋯ menu).
`seed.json` is the map that comes with an update; whichever is newer, it or `toolbox.json`, is used. `/lights.html` is the earlier page, kept for remote access, update from a file and restart.

## 3D view
The page is the real Hideout garden model (the same objects, textures and pines as the www.hideout.mt 3D walk, built from your plan editor layout), shown at night. Only your Govee lights (and the street lamps outside) light it. Each light glows in the model in its real colour and brightness.

- **Tap a light** in the 3D view to change its colour, brightness or on/off.
- **Place lights** switches to a flat plan view. Pick a light from the list, tap **Move** and then where it is; for floods and the projector, tap **Aim** and then where it points; for string lights and the neon rope, tap **Draw its line**, tap along its route, then **Finish line**. Set the height with the slider. Tap **Done** to save.
- Positions are saved on the Mac in `layout.json`, so every phone sees the same layout.
- Lights not placed yet wait by the gate with an orange marker.
- Away from the Mac, the page runs in **Demo** mode with simulated lights.

### How each light is drawn (from Govee's specs)
- **H7057 Flood Lights 2:** each kit is 4 heads of about 1,000 lumens. Place and aim each head on its own. With the API key, "This head only" colours one head.
- **H60A1 ceiling light:** 30 cm round, 2,400 lumens, a white centre with a colour ring.
- **H7070 projector:** a moving colour "aurora" wash plus red, green and blue laser dots where it lands.
- **H7020 string lights:** 15 m with 15 bulbs. Each bulb can show its own colour.
- **H61A8 neon rope:** 10 m. Colour can change along its length.
- When you draw a string or rope, the page shows the drawn length next to the real length.
- **Govee scenes:** with the API key, each light's own Govee scenes (the ones in the Govee app) appear under "Govee scenes". Govee doesn't report the colours a scene uses, so the 3D view shows those as an approximate colour shimmer.

## Govee features (with the API key)
Tap a light, then **From Govee**:
- **Scenes:** Govee's built-in effects for that light.
- **My DIY:** effects you made yourself in the Govee app.
- **Snapshots:** looks you saved in the Govee app.
- **Music mode:** the light's own microphone makes it react to the music around it.

**Gradient along the light** (Sunset, Ocean, Fire, Forest, Rainbow, BLANK) spreads colours along the string bulbs, the neon rope, the four flood heads or the ceiling ring.

These run inside the light itself. Govee doesn't report their colours, so the 3D shows a close match based on the effect's name.

Govee allows about 10 cloud commands per light per minute, so gradients are sent a band at a time.

## Each light's own functions
- **Flood kits:** colour per head ("This head only"), warm to cool white, scenes, music mode.
- **Ceiling lights:** separate switches for the **Main light** and the **Colour ring**. Govee scenes and music run on the ring while the main light stays white.
- **String lights:** **Paint bulbs**: pick a colour, then tap bulbs in the 3D. Also 4 music modes.
- **Neon rope:** **Paint the rope** section by section, plus scenes and music modes.
- **Projector:** aurora and laser looks come through its Govee scenes. It has no music mode.

## Music
**♪ Music** (bottom row) puts every light that has a microphone into music mode. In a light's From Govee → Music mode you can pick the mode (Energic, Rhythm, Spectrum, Rolling…) and set sensitivity, plus Auto colour on or off with your own colour. The real lights listen through their own microphones; the 3D plays a simulated beat (set the preview tempo) to show how each mode moves.

## Your own scenes
Set the lights how you want them, tap **＋ My scene** (end of the bottom row), name it and pick a movement (Still, Flicker, Pulse, Colour drift), then **Save scene**. It gets its own button next to Warm and Sunset. It saves every light's colour, brightness and painted bulbs. Scenes are kept on the Mac in `myscenes.json`; delete them from the same panel.

## Ceiling light: main light vs colour ring
In a ceiling light's panel, choose **Both / Main light / Colour ring**, then pick a colour or Warm/Cool white; it goes only to that part. The two switches turn each part on or off.

## Compact view
Use **–** to shrink a light's panel to one line (switch and colours), and **ⓘ** to see what the light can do. On a wide screen the panel sits on the right.

## Main view
Tap **⌂ Main view** once to save where the camera is as your main view. After that it glides back there, and the page opens on it. Press and hold it to save a new main view.

When you open a light to change it (from the light row or by tapping it), the view moves to where you can see its effect: under a ceiling light looking up, behind a flood or the projector so you see the beam and where it lands, under the middle of a string run, and back from the tree for the neon. What you're looking at stays clear of the panel. Closing the panel (×) takes you back to where you were.

## Light panel
Each light's panel has tabs: Colour, White, Music, Scenes and Gradient. Only the open tab shows, with brightness always at the bottom.
Ceiling light: pick Both, Main light or Colour ring at the top. Colours, whites and music go to that part. The small dot next to Main light and Colour ring switches that part on or off. The main light and the ring are separate: each keeps its own colour, white, scene or music, so the ring can run Candlelight while the main light is warm white or plays music.

## Copy a look
Tap ⧉ in a light's panel to copy its look to another light of the same model, or to all of them. That covers colour or white, brightness, painted parts, scene or music, and for the ceiling light the main light and ring separately. Govee scenes and music copy across. Your own DIY scenes and snapshots are saved in the Govee app for one light, so they may not exist on the other.

## Choosing lights
The dropdown next to HIDEOUT lists **All lights** and then every light (each flood head on its own). All lights opens the scenes (Warm, Sunset, Bonfire… Music) and your own saved scenes.

## Updating a saved scene
Play one of your scenes, change any lights, then tap the same scene again. Your changes are saved into it, keeping its name and movement. Tapping it again without changes just plays it.

## Moving light positions
In **All lights**, under *Light positions*: **Copy** puts every placed light, plus your main view, on the clipboard. On the other page, open All lights and tap **Paste** → **Place them**. Lights with the same name match first, then lights of the same model in order. After pasting, check each light is in the right spot.

## Look
The garden is drawn as line art at night: dark surfaces with light outlines, so the lights and the light they throw stand out. The brightness bar under the top bar always works on the light you have open, or on all lights when none is open (scenes keep running).

## Moving lights precisely
In Place lights, open a light: the arrow pad moves it away from / towards you and left / right as you are looking, ⟲ ⟳ turn it, ▼ ▲ lower and raise it. The middle button sets the step: 10 cm, 50 cm or 1 m. For floods, **Whole kit** moves and turns all the floods of that kit together; **This flood only** moves just one. Changes are saved straight away.

## Placing lights (drag and drop)
Tap **Place lights**. Every light shows its name. **Drag a light** to move it (a flood kit moves as one; pick *This flood only* to move one flood).
**Drag the orange ring** to aim a flood or the projector. A light that isn't placed yet: pick it in the list, then tap where it goes.
**Find it** blinks the real light so you know which one you're placing. The arrow pad is there for fine adjustments.

## Away from Hideout (only you and people you allow)
Uses a Cloudflare Tunnel with Cloudflare Access: the page gets its own web address, and only the email addresses you allow can open it
(they get a one-time code by email). The PIN is still asked too. Set it up once in the Cloudflare dashboard, then paste the tunnel token
in the page: **All lights → Away from Hideout → Set up…**. The Mac downloads and runs the tunnel itself, also after restarts.

## Speed
The garden is drawn as merged line art with no real-time lighting or shadows; each light draws a soft pool where its light lands.
The page draws at most ~30 frames a second, so it runs on older Macs.
