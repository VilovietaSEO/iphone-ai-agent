# Run iPhone Agent on a spare Mac

The Mac is where the agent runs. It reads incoming iMessages, runs scheduled work, and sends replies through Messages. Your iPhone is how you talk to it. Any iPhone that can send and receive iMessages from your configured mobile number can control the agent.

## Pick and prepare the Mac

1. Check **Apple menu → About This Mac**. The host needs **macOS 14 Sonoma or newer** and **Node.js 24 or newer**. A spare Mac mini, MacBook, or iMac can work if it meets those requirements. [Apple’s macOS Sonoma compatibility list](https://support.apple.com/en-us/105113)
2. Give the Mac reliable internet and leave it connected to power. Keep the macOS user running the agent logged in. The display can turn off while the Mac stays awake.
3. On a desktop Mac, open **System Settings → Energy** and turn on **Prevent automatic sleeping when the display is off**, if available. On a MacBook, look in **System Settings → Battery → Options** for the equivalent setting on the power adapter, and leave the lid open while it serves as the host. [Apple’s sleep and wake settings](https://support.apple.com/guide/mac-help/mchle41a6ccd/mac)

## Give the agent its own iMessage address

1. On the Mac, open **Messages** and sign in with a separate Apple Account for the agent. In **Messages → Settings → iMessage**, select the agent’s email address under the addresses that can receive messages. You can use this email address as the agent’s contact without buying a second phone line. [Apple’s Mac Messages setup](https://support.apple.com/guide/messages/set-up-messages-ichte16154fb/mac)
2. If you want to text a dedicated phone number instead, activate that number on a spare iPhone, then add it to Messages on the Mac. [Set up an optional prepaid number](t-mobile-prepaid.md)
3. From your everyday iPhone, send a direct blue-bubble iMessage to the agent’s email address or number. Confirm it appears in Messages on the Mac, then reply from the Mac to check both directions.

## Start the agent

Follow [Getting started](getting-started.md#install) to install the agent and grant Terminal permission to read and send through Messages. When the installer asks for your mobile number, enter the number you **send from** on your everyday iPhone, including the country code. That is the approved owner number.

Start the worker and leave its Terminal window running. From the approved iPhone, text the agent:

> List my scheduled tasks

The reply lists the saved schedules. After a restart, sign back in to the host’s macOS user and confirm the worker is watching for messages. The installer can set it to start at login.
