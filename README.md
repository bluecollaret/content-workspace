# BCET Workspace (iPhone and iPad app)

A plain notes app for planning videos: Thoughts, Outlines, Scripts, a teleprompter, and a mic that types what you say. The whole app is the web app in `www/`. This repo wraps it as an iPhone and iPad app with Capacitor so it can go to TestFlight.

## Build it (on a Mac with Xcode and CocoaPods)

    npm install
    npx cap add ios
    npx cap open ios

Then in Xcode:

1. Select the **App** target, **Signing & Capabilities**, pick your team. Change the bundle identifier if `com.bluecollaret.contentworkspace` is not available on your account.
2. Open `App/Info.plist` and add two entries (the app is refused a microphone without them):
   - `NSMicrophoneUsageDescription`: "The mic types what you say into your note."
   - `NSSpeechRecognitionUsageDescription`: "Your speech is turned into text in your note."
3. App icon: drag `www/icon-512.png` (or a 1024 version) into `Assets.xcassets/AppIcon`.
4. Set devices to iPhone and iPad. Run on a device, then **Product > Archive** and upload to TestFlight.

The name under the icon should read **BCET Workspace**: if the `ios/` project was generated before the rename, set **Display Name** on the App target (General tab) by hand.

After pulling new changes: `npx cap sync ios`, then build again.

## What works in this build and what does not

- Works on the device alone: notes, text styles, lists, swipes for sub-bullets, teleprompter, the mic (through `www/js/native-mic.js` and the speech-recognition plugin).
- Not yet in this build: Organize with Claude, Send to Notion, and syncing notes between devices. Those run through Claude's own page today and need a small server before they work here. Notes are saved on the device only.

## Never tested on a device

The mic bridge (`www/js/native-mic.js`) and the keyboard behaviour were written without a device or simulator. Expect to report back what breaks.
