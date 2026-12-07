# Light weight B weis OS · V2

A static, remote-friendly TV dashboard for the Samsung UN75MU800D. The interface fits a 1920 × 1080 canvas into the available browser viewport. It uses system fonts, original CSS shortcut artwork, locally synthesized audio, and two local JPEG wallpapers. The wallpapers total about 217 KB. All interface assets are served from the same site.

## Preview on a PC

Open `index.html` directly for a quick look. For consistent settings persistence, serve the folder over HTTP. With Python available, run this from the project folder:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) in your desktop browser. Press F11 for a more representative viewport. A browser can restrict or separate storage for pages opened directly from disk.

## Controls and settings

- Use the arrows to move focus and Enter or OK to select. On Home, Left and Right browse the streaming row. Down opens access to the dock, where Left and Right select Settings or Lock screen. Up returns to the streaming row.
- Use Escape or supported Back to move from shortcut editing to Settings, Home, or the lock screen. Visible Back and Lock screen buttons provide the same in-page navigation.
- Settings includes the startup chime, ambient lighting motion, clock format, Midnight and Graphite backgrounds, reduced motion, and shortcut customization. Ambient motion controls the wallpaper lighting. Reduced motion also disables the greeting, panel, and focus animations while preserving the greeting and navigation. A supported browser-level reduced-motion preference takes effect independently.
- In Customize shortcuts, select **Shortcut slot** to cycle through the six slots. Change the label, cycle through the built-in icons, and enter a full HTTP or HTTPS URL. Save before changing slots. Leave the address empty to make the tile unavailable. Up and Down move between fields and buttons. Left and Right edit text within a field, and the TV's on-screen keyboard handles text entry when available.
- The greeting lasts about 3.6 seconds on page initialization. The chime defaults to on. If autoplay is blocked, the first unlock offers another playback opportunity. Turning the chime on in Settings also previews it if audio is supported.
- Settings are stored per browser and origin using localStorage where available. If storage is blocked, edits still apply until the page reloads.
- Website tiles open the provider's website in the same tab. Use the browser's Back command to return. Samsung TV starts as an unavailable example. Native apps can be opened separately through Samsung Home.

## Host it over HTTPS

1. Prepare an upload folder containing `index.html`, `styles.css`, `app.js`, `wallpaper-midnight.jpg`, and `wallpaper-graphite.jpg` at its root. No build or server code is required.
2. With a static host you control, upload that folder and use the host's HTTPS address. Cloudflare Pages Direct Upload is one option. In its dashboard, open **Workers & Pages**, create a Pages project using the drag-and-drop option, and upload the folder. The host serves it at the project's HTTPS `pages.dev` address. [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
3. Open the HTTPS address on the TV and bookmark it. Once hosted, the TV loads the files from the host while the PC is off. A public static host makes these files publicly accessible.

## Samsung UN75MU800D checklist

- [ ] Load the HTTPS bookmark in Samsung Internet. Check certificate acceptance, canvas fit, browser chrome, and readability from the couch.
- [ ] Check that a fresh load shows the greeting and reaches the lock screen in roughly 3.6 seconds. Test a refresh and a complete power cycle separately. If the TV resumes an existing page, the greeting may not rerun.
- [ ] Confirm the TV's date, time and time zone. Verify the clock at a minute change and after the browser resumes.
- [ ] Press the remote's directional buttons and OK. Confirm visible focus and that arrows move between controls without scrolling the page. Check whether Samsung Internet delivers Back to the page or handles it as browser navigation. Use the visible buttons if Back is intercepted.
- [ ] Try both wallpapers and check panel legibility, the tile focus ring, and transition smoothness from the couch. Try switching Ambient motion off and Reduced motion on. Layered CSS gradients and highlights supply the glass effect when backdrop blur is unsupported.
- [ ] Check the chime on a fresh load, after first unlock, and with sound disabled. Autoplay, audio support, and what the TV considers a gesture vary.
- [ ] Edit a shortcut using the TV keyboard, refresh, and verify that the changes persist. Check that an empty URL is marked Unavailable and that Back returns from a provider's website.
- [ ] Test each streaming site independently for browser support, sign-in, DRM, and playback. A Website label describes the destination, and playback depends on that provider and browser.

Samsung's 2017 web-engine documentation informed the conservative HTML, CSS, and JavaScript choices. The remote key table documents packaged Smart TV apps. Actual events in Samsung Internet must be checked on the TV. [Samsung web-engine specifications](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html) · [Samsung remote key reference](https://developer.samsung.com/smarttv/develop/guides/user-interaction/remote-control.html)

The lock screen uses the device's local time. Native apps are accessed through Samsung Home.

The two original wallpapers were made with the built-in image generator and compressed locally. The Midnight prompt called for a broad, folded sculpture of smoked midnight-blue optical glass, with silver caustics on the right and a dark field for the clock. Graphite used black translucent obsidian folds in soft silver fog with restrained, monochrome light.
