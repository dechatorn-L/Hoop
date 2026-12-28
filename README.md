# Hoop Shot Counter

**English** | [ภาษาไทย](README.th.md)

[![Live demo](https://img.shields.io/badge/Live%20demo-Vercel-000000?logo=vercel&logoColor=white)](https://hoop-three.vercel.app/)
[![Vite 8](https://img.shields.io/badge/Vite-8.x-646CFF?logo=vite&logoColor=white)](package.json)
[![ONNX Runtime Web](https://img.shields.io/badge/ONNX%20Runtime-WebGPU%20%2F%20WASM-005CED?logo=onnx&logoColor=white)](#detection-models)
[![License: MIT](https://img.shields.io/badge/License-MIT-lightgrey.svg)](LICENSE)

A web app that counts made baskets while you practice alone. Set your phone where it can see the hoop, start practice, and the app adds to your score and plays a sound each time it detects a made basket. By default, detection runs in the browser on your own device, with no account or API key.

**[Open the app](https://hoop-three.vercel.app/)** on a phone, tablet or computer with a camera.

![Three phone screens: before opening the camera, during practice, and settings](assets/readme/phone-screens.jpg)

## Features

**Practice**

- The Start button stays disabled until the camera, model and rim are ready, and a line of text tells you what to do next.
- Pause and resume without losing your score, or undo the last basket if it was counted by mistake.
- Expand the camera to fill the screen. Only an outlined score floats over the picture, so you stay visible if you record the screen.

**Detection**

- During practice, the app zooms in around the rim so the ball looks larger to the model.
- Frame the rim yourself if automatic detection misses it or gets it wrong.
- A warning sound plays when the camera or model stops, the locked rim frame no longer fits, or the rim has been out of sight for a while.

**Personal settings**

- Choose a built-in sound, a random one, or your own audio file.
- Switch between Thai and English without restarting the camera or losing your score.

![Expanded camera in landscape, with the score at the top left and the controls in a black bar on the right](assets/readme/expanded-camera-landscape.jpg)

The screenshots show the Thai interface in a desktop browser. The model is running for real, but on a **simulated court video**, so they are not evidence of accuracy on a real court.

## How to practice

1. Put your device somewhere stable where it can see the whole rim and the path of the ball.
2. Select **Open Camera** and allow camera access. The model loads at the same time. To use another camera, open **Controls**.
3. Follow the message under the Start button.
4. If the app can't find the rim or frames it wrongly, select **Lock Rim**. Drag a box or tap two corners, then select **Confirm Rim**.
5. Select **Start Practice**. Baskets count only from this point.

For help with camera placement, open **Controls → Positioning guidance**.

<details>
<summary>What pauses counting, and what is kept</summary>

- **Changing the camera, rim frame or scoring rule** pauses counting. Select **Resume Practice** when you are ready.
- **A camera or model failure, or a locked frame that no longer fits the rim,** pauses counting and plays a double warning sound.
- **Losing sight of the rim for about 10 seconds** plays one warning but does not pause.
- **Rotating the screen** sets the locked frame aside, because it belongs to the orientation you drew it in. The app looks for the rim itself, and the frame returns when you rotate back.
- **Undo last basket** works once per newly counted basket.
- **Reset** asks for confirmation, then clears the score and keeps your settings.
- **Reloading the page** keeps the score, but you need to open the camera again. Closing the tab clears it. The app does not store a practice history.

</details>

## Run it locally

You need Node.js `^20.19.0 || >=22.12.0`, npm, and a camera your browser can use.

```sh
git clone https://github.com/dechatorn-L/Hoop.git
cd Hoop
npm ci
npm run dev
```

Open <https://localhost:5173>. The development server uses a self-signed HTTPS certificate, so your browser may show a warning. The local models are included and need no `.env` file.

### Test local code on a phone

**With a Cloudflare tunnel.** This builds the app and prints a temporary HTTPS address. The phone can be on any network.

```sh
npm run tunnel:cf
```

> [!IMPORTANT]
> Anyone with the tunnel address can open the app while the tunnel is running. Share it only with your testers, and press `Ctrl+C` to close it. Run the command again after changing code.

**On the same network.** Keep `npm run dev` running, then print the address to open on the phone from a second terminal:

```sh
npm run ip
```

Browsers allow camera access only in a secure context. Getting past a certificate warning does not guarantee that the camera will work. If it doesn't, use the tunnel.

## Detection models

Change the model under **Settings → Advanced: model and detection**.

| Model | Size | Notes |
| --- | --- | --- |
| Local ONNX: Swish-Vision | 11.7 MB | Default |
| Local ONNX: Swish INT8 | 3.3 MB | Smaller download. Not yet validated on physical devices |
| Roboflow: Custom Model ID | Varies | Your own model. Needs an internet connection, a Model ID (`project/version`) and a publishable key |

Local models try WebGPU first and fall back to WASM. If a custom Roboflow model fails to load, the app tries Local Swish instead.

Local detection does not make this an offline app. Your browser still has to load the page, model and runtime from the server.

### Scoring rules

- **Through the rim, then below it (recommended, default):** counts a ball seen crossing the rim and coming out underneath. Works with the local models.
- **Original rule:** checks the full picture. Try it if the recommended rule miscounts on your court. Custom Roboflow models always use this rule.

The app returns to the recommended rule each time you open it.

### Use your own Roboflow model

Choose **Roboflow: Custom Model ID** in the app and enter your Model ID and publishable key. The app saves the key in that browser's `localStorage`.

To supply the key through a file instead, copy `.env.example` to `.env` if you don't already have one, set `VITE_ROBOFLOW_API_KEY`, and restart Vite. You still enter the Model ID in the app.

> [!WARNING]
> Every `VITE_*` value ends up in code sent to the browser. Never put a private key in one, and never commit `.env`.

**ROI Turbo** limits Roboflow detection to the area around a rim frame you have confirmed. It appears only for custom models.

The `NOTION_*` values in `.env.example` are for project tracking and are not needed to run the app.

## How it works

```mermaid
flowchart LR
  camera["Camera"] --> detection["Local ONNX worker or custom Roboflow model"]
  camera --> preview["Camera view and canvas"]
  detection --> preview
  detection --> gate{"Practicing?"}
  gate -- "Yes" --> tracker["ShotTracker checks for a made basket"]
  tracker --> feedback["Add to the score and play a sound"]
```

Detection runs separately from drawing. Ball and rim positions use the coordinates of the original camera image, so resizing or expanding the view does not move them.

With the recommended rule, the app crops a square four times as wide as the rim. If it loses the rim for 1.5 seconds, it searches the full picture and then sections of it.

WASM uses up to four threads when the server sends COOP and COEP headers, and one thread otherwise. The headers are set in [`vite.config.js`](vite.config.js) and [`vercel.json`](vercel.json).

## Limitations

- **Accuracy on real courts has not been measured.** The recommended rule was tuned with simulated shots. Results depend on the model, camera angle, light and device.
- **One camera cannot judge depth.** A miss that appears to fall through the rim may be counted. Use **Undo last basket** to correct it.
- **Device testing is limited.** The app has automated desktop browser tests and screen feedback from a Xiaomi 13. Safari, iPad and Android tablets have not been verified, and a full 10-minute practice session on a real device is still to be tested.
- **The floating score view** has been checked only in a desktop browser, as of 27 December 2026. It has not been tried on a phone or in a real screen recording.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| The camera does not open | Use HTTPS, allow camera access for the site, and close other apps using the camera. |
| Start Practice is disabled | Read the message under the button. If the app can't find the rim, use **Lock Rim**. |
| The model does not load | Check your connection and select **Try loading the model again**. For a custom model, check the Model ID and key. |
| The app says the device is slow | Detection has dropped below about 6 pictures per second, so baskets may be missed. Close other apps, turn off battery saver, and let a hot device cool down. |
| You hear a double warning sound | Read the message on screen. Check that the camera still points at the rim, then use **Edit Rim** or **Unlock** if the frame is off. If counting has paused, resume when ready. |
| Baskets are often miscounted | Keep the camera still with the whole rim in view, lock the rim yourself, or try the original scoring rule. |
| There is no sound | Tap the page or select **Test sound**, then check the volume in the app and on the device. |
| Your audio file is missing after a reload | Uploaded audio is not saved. Choose the file again (maximum 10 MiB). |
| There are black bars around the picture | The app shows the full camera frame without cropping, so bars appear when its shape differs from the screen. |
| A phone can't reach the local server | Check the address, network and firewall, and make sure the server is still running. |
| Settings are not remembered | The browser may be blocking site storage. You can keep practicing with the current settings. |

## Development

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the HTTPS development server on port 5173 |
| `npm run build` | Build for production into `dist/` |
| `npm run preview` | Serve the production build locally |
| `node tests/repro-test.mjs` | Test scoring and sound selection |
| `node tests/scoring-mode-test.mjs` | Test both scoring rules |
| `node tests/sound-test.mjs` | Test that the build includes every sound, and that a sound still plays if a file fails to load |

<details>
<summary>Browser tests</summary>

These need the `playwright` package and a Chromium browser, which are not among the app's dependencies. Keep `npm run dev` running, then:

```sh
node tests/practice-test.mjs
node tests/camera-view-test.mjs
node tests/detection-test.mjs
node tests/local-roi-live-test.mjs
node tests/resilience-test.mjs
node tests/production-test.mjs
```

`production-test.mjs` makes its own temporary build and starts its own server.

| Variable | Purpose |
| --- | --- |
| `HOOP_PLAYWRIGHT_MODULE` | Name or absolute path of the installed Playwright package |
| `HOOP_BROWSER_CHANNEL` | Installed browser to use, such as `chrome` or `msedge` |
| `HOOP_TEST_URL` | Server to test. Defaults to `https://localhost:5173/` |

Some cases use simulated camera or model output. Passing on a desktop does not replace checking the camera, sound and touch controls on a phone.

</details>

### Project structure

```text
Hoop/
├── index.html                    Practice screen, controls and settings
├── styles/                       Layout and themes
├── src/
│   ├── main.js                   Connects camera, model, practice state and score
│   ├── camera.js                 Camera access and switching
│   ├── detector.js               Model selection, cropping and fallback
│   ├── onnx-worker-detector.js   Manages the ONNX workers
│   ├── worker/onnx.worker.js     Runs the model with WebGPU or WASM
│   ├── detections.js             Sorts detections into rim, ball and made basket
│   ├── shot-tracker.js           Ball tracking, scoring and cooldown
│   ├── two-gate-crossing.js      Recommended scoring rule
│   ├── rim-lock.js               Checks that a locked frame still fits the rim
│   ├── ui.js                     Expanded camera, rim framing and score display
│   ├── i18n.js                   Thai and English text
│   ├── sound-manager.js          Sound playback with Web Audio
│   └── config.js                 Defaults and model list
├── public/                       Models and fonts
├── sounds/                       Built-in sounds
├── scripts/                      Tunnel and network address tools
├── tests/                        Logic and browser tests
└── vercel.json                   Production security and cache headers
```

The app is written in plain JavaScript modules, HTML and CSS, and built with Vite. It runs models with `onnxruntime-web` and `inferencejs`.

More detail: [product context](PRODUCT.md), [design system](DESIGN.md), [glossary](GLOSSARY.md).

## Contributing

Report bugs and suggest features in [GitHub Issues](https://github.com/dechatorn-L/Hoop/issues). For camera or counting problems, include:

- your device, operating system, and browser version
- the model, the camera (front or back) and the screen orientation
- the steps to reproduce it, what you expected, and what happened
- any screenshots or error messages, with API keys and personal information removed

Before opening a [pull request](https://github.com/dechatorn-L/Hoop/pulls), read the [repository guidance](AGENTS.md) and keep the change focused. Run `npm run build` for app changes and `node tests/repro-test.mjs` for scoring or sound changes, plus the browser tests for the parts you touched. List the checks you ran, and say which used simulated input and which used a real device.

## License

The code is released under the [MIT License](LICENSE). The bundled fonts, [Sarabun](public/fonts/sarabun-OFL.txt) and [Archivo](public/fonts/archivo-OFL.txt), use the SIL Open Font License.
