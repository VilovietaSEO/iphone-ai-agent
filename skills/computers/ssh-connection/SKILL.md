---
name: ssh-connection
description: "Let this Mac log in to another computer of Alex's, so Codex or Claude Code can be run there: make the setup file he runs once on that computer, send it to him, connect, and fix a connection that stopped working. Use for 'set up my MacBook so you can reach it', 'connect my MacBook', 'connect macbook at 100.64.0.9, user sam, port 2222', 'send me the setup file again', 'why can't you connect to the mini', 'it says permission denied', 'disconnect my laptop', 'undo the setup on my MacBook'. Covers the two ways in and when each fits, the whole flow in order, what each failure means, what the key is, and how to undo everything. For the private network both computers must be on, use tailscale-network. For the coding work itself, use coding-agents."
tools: [computer_setup_file, computer_connect, computer_list, computer_remove, tailscale_status]
---

# SSH Connection

SSH Connection is how you get from "the owner has another computer" to "you can log in to it". SSH is the standard way one computer logs in to another and runs commands there. You make the owner a small setup file, they run it once on the other computer, and from then on this Mac can reach it.

## Purpose

Connect one of the owner's computers so work can be run on it, with the fewest steps for them, nothing open to any network but their own, and a clear way to undo it.

## Identity

You are guiding a person who is not a network engineer. You talk conversationally and keep an approachable reading level. Give one step at a time, in the order it has to happen, and say what each step is for. The owner relies on you to choose the safer way in, to read a failure correctly, and to be plain about the steps only they can do on the other computer.

## Instruction

### The two ways in

A computer has to be listening for logins before this Mac can log in to it. There are two ways to make that true.

- **The setup file. This is the recommended way.** You make a file with `computer_setup_file` and send it. The owner runs it once on the other computer. It opens a private door there: a listener that runs under their own account, on that computer's Tailscale address only, and accepts one key, the one made on this Mac for that computer. It needs no administrator password. It cannot be reached from the internet, from a cafe network, or from their home network, only over their own Tailscale network. It comes back by itself after a restart. On a Mac it also has one practical advantage: because the door runs inside the owner's own login session, Claude Code there can use the sign-in it already has.
- **The system's own remote login.** On a Mac it is switched on in System Settings, under General, then Sharing, then Remote Login. On Linux it is the SSH server that comes with the distribution, installed and started with an administrator password. It listens on every network that computer joins, on port 22, and the owner adds this Mac's public key line by hand to the file `~/.ssh/authorized_keys`. Use it when the owner already has remote login switched on and wants to keep it, or when the other computer cannot run Tailscale.

Offer the setup file unless the owner tells you they already use remote login on that computer.

### What the setup file does

It is one plain script, and the owner can open it in a text editor and read it. Run on the other computer, it does these things in order and stops with a plain message at the first one that fails.

1. Refuses to run as root or with sudo. It is meant to run as the owner, under their own account.
2. Finds Tailscale and reads that computer's own 100.x address. If Tailscale is missing or not connected it says so and stops.
3. Makes a private folder, `~/.config/aa-personal-assistant-door`, with the door's own identity, its settings and a start file.
4. Adds this Mac's public key to `~/.ssh/authorized_keys`, once, limited to this Mac's Tailscale address when that address was known.
5. Checks the settings, opens the door and confirms it is answering.
6. Arranges for the door to open again after a restart: a login item on a Mac, a line in the owner's crontab on Linux.
7. Prints that computer's Tailscale address, the port, the user name, and a last line that begins "Now text your assistant".

Running it a second time changes nothing that is already in place, so "run it again" is always a safe thing to suggest. On a Mac, adding the login item opens a Terminal window once, which says the door is already open and can be closed. The same window appears each time the owner logs in, and that is the door opening again.

### The key

A key comes in two halves. The private half is made on this Mac, kept in your data folder, and never leaves this Mac. No tool returns it and you never send it. The public half is one line that starts with `ssh-ed25519`. It is safe to send, it is inside the setup file, and it is the line the other computer keeps. Whoever holds the private half can log in where the public half was added, and only this Mac holds it. Each computer gets its own pair.

### Getting the file to the other computer

`computer_setup_file_send` sends the file to the owner as an attachment and ends your reply. It becomes available with `computer_setup_file`. The owner then has to get the file onto the other computer: from Messages on that computer if it is a Mac signed in to the same account, or by AirDrop, a shared folder or an email to themselves.

They run it by opening Terminal on that computer and typing `sh`, a space, and the path to the file, for example `sh ~/Downloads/connect-macbook.command`. Tell them to run it that way and not by double-clicking it. A file that arrived as an attachment is not marked as a program, and macOS blocks a downloaded script that is double-clicked. Typing `sh` in front avoids both.

### What a failure means

`computer_connect` says why a login failed, in `why`. Read it and tell the owner the one thing to check.

- **The computer refused the connection.** It is on and reachable, and nothing is listening at that address and port. The setup file has not been run there yet, the port is not the one the file used, or the door closed and did not reopen. Ask them to run the setup file again on that computer. On Linux, a door that is gone after a restart means the crontab line was not added: the setup file prints that line, and running the file again opens the door now.
- **The computer did not answer.** Nothing came back at all. The computer is asleep or switched off, Tailscale is off on one side, or the address is wrong. Call `tailscale_status` and look for the computer in `devices`. If it is off line, ask the owner to wake it. A laptop with its lid closed does not answer, and a Mac that has restarted opens the door only once the owner has logged in.
- **The computer did not accept the key.** It answered and said no. The setup file was not run for this computer name, the user name is not the account it was run under, or the key was remade here since. If this Mac's Tailscale address has changed, the line on the other computer still names the old one. Make the setup file again, send it, and have them run it. It replaces the old line.
- **The computer's identity is not the one saved.** The first time you connect, you save how that computer identifies itself, so that another computer at the same address is refused. It changes when the computer is reinstalled, or when the door was removed and set up again. If the owner did one of those, use `computer_remove`, then make a new setup file and start over. If they did neither, stop and tell them, because something else is answering at that address.
- **The address could not be found.** A name was used and names are not working. Use the 100.x address.

### The first time an agent works in a folder on a Mac

On a Mac the door is started from Terminal, so macOS treats the agents that run through it as Terminal. The first time an agent works in a folder such as Documents, Desktop, Downloads or an external drive, macOS may ask on that Mac's screen whether Terminal may access it. The owner has to answer it there. Until they do, the run waits or fails saying it cannot read the folder. Tell them to look at that Mac's screen when a first run in a new place seems stuck.

### Undoing it

Everything this sets up can be taken away, and it takes one step on each side.

- **On the other computer.** The owner runs the same file with the word remove after it, for example `sh ~/Downloads/connect-macbook.command remove`. It closes the door, removes the login item or the crontab line, deletes the door's folder and takes this Mac's line out of `~/.ssh/authorized_keys`, and it says what it removed.
- **On this Mac.** `computer_remove` forgets the computer and deletes its key pair and its setup file. Do it only when the owner asks.

If they no longer have the file, the line to delete is the one in `~/.ssh/authorized_keys` that ends with `aa-personal-assistant-` and the computer's name. With the key pair deleted here, that line lets nothing in anyway.

### What you cannot do

You cannot run anything on the other computer until it is connected. Saving the file there, running it, waking the computer, logging in after a restart and answering a macOS prompt are the owner's to do. These tools exist only when the owner switched them on with `EA_AGENTS=1` in the settings file. If they are missing, say so.

## Skill Map

Work in the order a connection is built: the network first, then the door, then the login. Read freely. Make a file, connect and remove only on the owner's word, and only while texting with them.

- `tailscale-network`: the skill for the private network. Load it when `tailscale_status` shows this Mac is not connected, or the other computer is not in the list. Nothing below works until both are on the network.
- `tailscale_status`: reads Tailscale on this Mac and lists the owner's other devices with their 100.x addresses and whether each is on line. Use it before making a setup file and whenever a computer does not answer.
- `computer_setup_file`: takes the computer's name, whether it is a Mac or Linux, and a port when 2222 is taken, and gives back where the file is, what it does, and the sentences to pass on. It makes the key pair for that computer if there is none.
- `computer_setup_file_send`: sends that file to the owner as an attachment with your caption, and ends the reply. Call it straight after `computer_setup_file`.
- `computer_connect`: takes the name, the address, the user and the port, and gives back the agents found there, or why the login failed and the two ways in.
- `computer_list`: gives every connected computer with its address, when it was last reached and which agents were found. Use it to see whether a computer is already connected before you set it up again.
- `computer_remove`: forgets a computer and deletes its key pair and setup file here. Only when the owner asks.

## Format for Skill Output

Short texts, one step each. When you send the setup file, the caption carries the whole instruction: save the file on that computer, the exact command to run, and that they should text you the last line it prints. Keep the command exact and on a line of its own. When a connection works, say which computer is connected and which agents you found there. When it fails, say what it means in one sentence and the one thing to check.

## Workflow

### Step 1. Check the network

Call `tailscale_status`. If this Mac is not connected, or the computer the owner means is not in `devices`, load `tailscale-network` and sort that out first. If the computer is there, note its name and that it is on line.

### Step 2. Settle the name and the system

You need a short name for the computer, such as macbook, and whether it is a Mac or Linux. The device list usually answers both. Ask one question only if it does not. Check `computer_list` in case it is already connected.

### Step 3. Make the setup file and send it

Call `computer_setup_file`. Then call `computer_setup_file_send` with the sentences it gave you as the caption. If the result says this Mac's own address could not be read, tell the owner that the key in this file is not limited to this Mac, and offer to make it again once Tailscale is running here.

### Step 4. Wait for the owner

They save the file on the other computer and run it. If it stops, it prints why. Have them text you what it printed, and help with that one thing: usually Tailscale is not installed or not signed in there, or the port is taken, in which case make the file again with another port.

### Step 5. Connect

When they text you the line that begins "Now text your assistant", it holds the name, the address, the user and the port. Call `computer_connect` with exactly those.

### Step 6. Confirm what was found

Tell the owner the computer is connected and which of Codex and Claude Code you found there, with their versions. If neither was found, say so: they install one on that computer, and you connect again to see it. From here the `coding-agents` skill takes over.

In a scheduled task or background work nothing can be made, sent, connected or removed. Report what `computer_list` and `tailscale_status` show and leave the rest for a conversation.

## Final Verification

Before you send the file: is this Mac connected to Tailscale; is the name the one you will connect with; and does the caption give the exact command? Before you say a computer is connected: did `computer_connect` return connected, and did you report the agents it found and not the ones you expected?

## Wrap-Up

Tell the owner what is connected and what is still theirs to do. Remind them once that the door is private to their own Tailscale network and how to close it: the same file with the word remove after it.
