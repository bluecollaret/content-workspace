# BCET Workspace (iPhone and iPad app)

A plain notes app for planning videos: Thoughts, Outlines, Scripts, a teleprompter, and a mic that types what you say. The whole app is the web app in `www/`. This repo wraps it as an iPhone and iPad app with Capacitor so it can go to TestFlight.

## Build it (on a Mac with Xcode and CocoaPods)

    npm install
    npx cap add ios
    npx cap open ios

Then in Xcode:

1. Select the **App** target, **Signing & Capabilities**, pick your team. Change the bundle identifier if `com.bluecollaret.contentworkspace` is not available on your account.
2. Open `App/Info.plist`. It needs these four entries. **Without the camera and Photos ones, iOS closes the app when Film opens or saves** (added 2026-12-23):
   - `NSCameraUsageDescription`: "The camera films you while your words are on screen."
   - `NSMicrophoneUsageDescription`: "The mic types what you say into your note, and records your voice when you film."
   - `NSPhotoLibraryAddUsageDescription`: "Saves the video you filmed to your Photos."
   - `NSSpeechRecognitionUsageDescription`: "Your speech is turned into text in your note."
3. App icon: drag `www/icon-512.png` (or a 1024 version) into `Assets.xcassets/AppIcon`.
4. Set devices to iPhone and iPad. Run on a device, then **Product > Archive** and upload to TestFlight.

The name under the icon should read **BCET Workspace**: if the `ios/` project was generated before the rename, set **Display Name** on the App target (General tab) by hand.

After pulling new changes: `npx cap sync ios`, then build again.

## What works in this build and what does not (2026-12-23)

- **Notes:** saved on the device, and synced to the other devices through the server named in `www/js/config.js`. Text styles, lists, swipes for sub-bullets, the mic.
- **Organize:** turns a note into a script, an outline or several videos. Needs the same server.
- **Teleprompter:** works with no signal.
- **Send to Notion:** not in this app. It works on Claude's own page only.
- **Film (new):** the front camera with the note's words on screen while it records, in full HD. Save opens the share sheet; "Save Video" puts it in Photos. No new plugin: it uses the web camera inside the app.
- **Frameworks, and suggestions from calls and texts: hidden in this app.** They show only when the app is given Paul's framework file, which this build doesn't have. Nothing to do.

## Check these after a build

1. Open a note, tap the three dots, then **Film**. iOS asks for the camera and the mic. The front camera shows with the words over it.
2. Record ten seconds, stop, tap **Save to this phone**, then **Save Video**. It should be in Photos, upright.
3. Tap **Organize** on a note. A script or outline comes up.

## What was tested

Film was run in the iPhone simulator, inside a bare WKWebView app that loads `www/` from `capacitor://localhost`: camera, recording and the share sheet worked. The simulator's camera is a test pattern, and that app was not this Capacitor project. **Not tested on a real iPhone or iPad**, so please report anything that breaks.
