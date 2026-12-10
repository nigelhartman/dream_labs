# Official hack guide: CLAD & CLAD Collab (copied from hackathon-guide-unitedxr-2026.vercel.app, Thu 10 Dec)

Title: SPECS Hack: Brussels ’26 — Participant Guide
URL: https://hackathon-guide-unitedxr-2026.vercel.app/
Source element: <article>
---
Expand all
Collapse all
Watch on YouTube: what CLAD is and how the agent builds, tests and fixes inside Lens Studio.
Watch on YouTube: a team building in one shared project.

About the CLAD Collab video

• The Lens Studio version is not 5.25.1, it is actually 5.25.2.
• There is no achievement system in this hackathon. Please disregard that information throughout the video.
• The video says CLAD Collab needs a local connection. Disregard that detail: it works on any Wi-Fi. When the network does not let your computers connect, CLAD Collab switches to an internet relay by itself (both computers online, same CLAD Collab version).
The CLAD extension (ls-extensions):
• With CLAD Collab (the right video), the right version is installed for you automatically. Nothing to download.
• With CLAD on its own (the left video), you download and install it yourself: the link is right below.

G
GITHUB.COM
Latest CLAD extension (ls-extensions)
Only if you use CLAD on its own: CLAD Collab installs the right version for you. The latest CLAD for this hackathon (ls-clad 1.2.0, in the official repository since 9 December). For Claude Code, Codex and Cursor; the install steps are in the README.
Open ↗
CLAD Collab · the whole team in one Lens Studio project

CLAD gives your AI assistant the Lens Studio tools. CLAD Collab puts the team around them: everyone runs their own Lens Studio and their own agent, while the scene, the assets, the selection and the cursors stay in sync over the local network, or through an internet relay when the network does not let your computers talk (an office or guest Wi-Fi, a firewall). Everything is encrypted with your invite code; the relay only carries messages it cannot read. The project is saved to GitHub after every finished task, so nothing is lost when someone leaves.

One shared project: the leader starts it, the team joins, everyone builds with their own agents, and GitHub keeps every version.

How to use this page. Each section below opens on a click and covers one part of the app, in the order you meet it: before your team starts, setup, start, join, the top bar, the notifications, the agents, the conversation, the referee, the plan, the editor, drawing, layout, the right panel, GitHub, sync, leaving, the common asks, a list of everything that can go wrong, and a workflow. Expand all at the top opens everything for a read-through or a browser search.

Everyone on the team needs:
• Lens Studio 5.25.2: one download address, the link on Download to start (the same one the app opens); on a Mac in the Applications folder. It is the only build CLAD Collab uses, and the app names it when it is missing.
• CLAD Collab for Mac or Windows, from the same tab. It brings the Lens Studio extension (ls-extensions) with it, already set up.
• Claude Code or Codex, one is enough, signed in. Required setup installs it if needed.
• The same Wi-Fi. The app finds teammates on the local network; a VPN, a guest or hotel network that keeps devices apart, or two different networks block it.
• For the leader only: a GitHub account that can write to the project's repository. Teammates need no GitHub: even a computer that cannot read the repository joins, with the project sent by the leader over the network.

CC
CLAD COLLAB
Download CLAD Collab for Mac
Open the disk image and drag CLAD Collab to Applications.
Open ↗
CC
CLAD COLLAB
Download CLAD Collab for Windows
Run the setup program.
Open ↗

Something not working? Open section 18 · Troubleshooting at the bottom of this page. First card: on a Mac, CLAD Collab opens in the browser instead of its own window, and the one command that fixes it.

0 · Before your team starts: ten minutes that save the first hour
Install the app, finish Required setup, pick your name and role, connect GitHub only if you may lead. Do it before device checkout at 11:00, and the rest of the day is for building.

Do this on your own laptop as soon as you have the guide, before device checkout at 11:00. Venue Wi-Fi is shared by about 100 people, so start the downloads early.

1

Install CLAD Collab from the links above, and Lens Studio 5.25.2 from Download to start. Open the app once; your computer asks for a few confirmations (they are in the yellow box next to your download on Download to start).

2

Type your name in the first window, pick your lenses and your role, press Continue.

3

Finish Required setup when it opens: Set up everything, then Allow on each permission. The installs come first; the tour's offer comes after. Close the window when it says everything is ready.

4

Connect GitHub only if you may lead a team (start screen → GitHub → Connect: a sign-in to github.com in your browser): the leader's computer saves the versions. Teammates need no GitHub at all. Snap computers only: the sign-in that works there is the SSH key from snapaccess credentials refresh; run it before you start and again each morning, those keys expire overnight, and the browser sign-in is refused by the company proxy.

5

Take the two-minute tour, or skip it. You are ready: once your team has formed, the leader starts the session and everyone joins with the code.

1 · Required setup
One window checks this computer and installs what is missing. Start and Join stay disabled until it is done.

Required setup opens by itself when something is missing, and from Set up this computer on the start screen. On the left, every item with its state in a word: Needs you, Checking, Optional, Ready. On the right, the item you select: what it is for, what is wrong in plain words, and one action. Every missing item has its own Install button in the list. The bar at the top reads N of 8 ready; Why these tools? at the bottom left explains the choices in three lines.

1

Open CLAD Collab. The first time, see the yellow box next to your download on Download to start for the confirmations your computer asks for.

2

The first window asks What’s your name? Type the name your teammates see on your cursor and your prompts, pick your lenses (they colour your cursor and your avatar) and, if you like, Your role: Designer, Developer, Creative technologist, 3D artist, Producer, Sound, or No role. The role shows next to your name and the team plan gives you tasks that fit it. Press Continue. Then Required setup opens by itself while something is missing, and the two-minute tour (See how CLAD Collab works: Start tour or Skip tour) is offered once that is done. The name box on the start screen takes typing straight away, too.

3

In Required setup, click an item under Needs you to read what it wants, or press the Install button on its row. Most items have one action: Install, Allow, Sign in. Set up everything runs every install in one go: git, Git LFS, the GitHub CLI, and the agent you pick (Claude Code or Codex, one is enough), with no Homebrew or winget needed.

4

Agent sign-in stays yours: the window opens the agent's sign-in page in your browser; come back when it is done. The item turns Signed in.

5

Permissions (Mac): one row per permission with one sentence of why. Accessibility places this window beside Lens Studio and shows teammates' cursors on the right panel; Local network finds sessions nearby; Incoming connections (firewall) lets teammates connect to you when you lead; Your Documents folder is where projects live. Press Allow on each: macOS asks right then. macOS names node in those windows: that is CLAD Collab's engine. Optional ones have Continue without.

6

Check again is only for after you installed or allowed something yourself, outside the app (Lens Studio, a permission in System Settings); the app checks by itself otherwise. When every required item is ready the window closes by itself and a note says you can start or join.

7

Codex users: press Use Codex instead under the agent cards on the start screen (it shows when Codex is installed but not set up): it switches your agent to Codex and adds its ls-clad plugin. One agent is enough, Claude Code or Codex; you can switch back the same way.

The first window: your name, your lenses and your role. The role shows next to your name and steers the team plan.
Required setup: pick an item on the left, act on the right. It closes by itself when everything is ready.
The Permissions item: Allow makes macOS ask right then.

If something is off:
• Lens Studio: Download needed although it is installed: only 5.25.2 is used, in the Applications folder on a Mac. Another version, or a copy in Downloads, is not found. The item names the exact build it expects and its Download opens the same page as Download to start. Install the right one, then Check again. A folder with another name is fine when the build inside is the right one: the item says so.
• Agent: not signed in after you signed in: press Check again. For Claude Code the app also accepts a company-managed sign-in; the item then tells you which command refreshes it.
• CLAD extension: One click stays after Set up everything: open the item and press its button once more; the extension comes with the app and needs no download.
• Blocked (red) on a permission: press Open settings. For the firewall: System Settings → Network → Firewall, allow incoming connections for CLAD Collab (listed as node). For Accessibility: System Settings → Privacy & Security → Accessibility, switch on node. Then Check again.
• Windows: on Windows protected your PC, click More info → Run anyway; when Windows Firewall asks about Node.js, click Allow access with Private networks ticked. WebView2 is installed by Windows itself if it is missing.
• Start session or Join session stay disabled: the line under the button says why, with Open setup when setup is the reason.
• Nothing under the prompt box later says CLAD · N skills: the extension is not set up. Open Set up this computer again.
• An error message stays on the screen: on purpose, so you can read it; dismiss it with its ✕. Information goes away by itself.

2 · Start a session (you become the leader)
New project, Open existing or From GitHub, the editor layout for the team, then Start session. Lens Studio opens in a new window.

The start screen has one hero: Start a session or Join a session, chosen with the two tabs at the top. The left column lists what this computer brings: You (name and lenses), Agent (Claude Code or Codex, with the model and effort new conversations start with), Lens Studio (the build it found), This computer (the setup checks), GitHub (your connected accounts) and Slash commands. Whoever starts the session is its leader: the project is saved to the leader's GitHub, the leader turns the team plan into tasks, and Sync everyone to the leader makes every computer match the leader's project. The leader's computer must therefore be able to write to the project's repository. Once you are in, the glasses of everyone in the session sit next to the project name, top left.

1

New project: type a Project name. Under Repository paste the link of an empty GitHub repository, or pick one of yours after Connect under GitHub. Create one makes an empty repository for you with the GitHub CLI: it is a public repository, so review credentials before sharing its link. Pick a Template: Specs Base Template (Interaction Kit, UI Kit, Motion, Icons, ready for SPECS), Specs Base Template with examples (the same plus the Interaction Kit examples), Lens Studio default (empty), or Your template… (one of your own projects).

2

Open existing: Choose… a project folder on this computer. It must be in a GitHub repository, or add an empty one in the field that appears, so the team gets saved versions. Pictures and other large files that were saved to the repository before it had the Git LFS rules are converted when the session starts, in a saved version of their own, so teammates can join.

3

From GitHub: paste a repository link (or a link to a folder on a branch). It is cloned with LFS, and everyone who joins gets exactly that commit.

4

Editor layout: Own layouts (everyone arranges their Lens Studio panels as they like; teammates' cursors and drawings land on the same row, field or panel in your arrangement) or Same layout for everyone (everyone's panels follow yours; easiest for pointing and drawing). You can switch during the session.

5

Read the Leader line: You will be the leader. The ⓘ says what that means.

6

Click Start session →. Same network? asks once whether everyone is on the same Wi-Fi (your address and network are shown; Can't connect? folds out the usual causes). Then Starting your session lists its steps: this computer is checked, including whether it can save to the repository (a session never starts with a leader who cannot), the template or repository is fetched, Lens Studio opens the project in a new window with live sync on. Your other Lens Studio windows are left alone.

7

The session screen appears with your project live. The copy of the project lives in Documents → LS Collab.

New project → Start session. The steps say what is happening while Lens Studio opens.

If something is off:
• Start session is disabled: the line under it says why: Pick your name first, Add an empty GitHub repository for the project (a link that scrolls you to the field), or setup. Click the reason: it takes you to the field.
• Create one does nothing: it needs a GitHub account connected under GitHub → Connect (the GitHub CLI sign-in opens in the browser; the code to enter is shown).
• This repository is not empty: a new project needs an empty repository. Create one, or use From GitHub to open what is in it.
• This computer cannot save to the repository, before anything starts: the message says which case it is: no sign-in stored for GitHub, a key that is not accepted, or an account that can only read. GitHub → Connect signs this computer in to github.com in the browser; if the repository belongs to someone else, ask its owner to add you as a collaborator. Snap computers only: SSH is what works there: run snapaccess credentials refresh, then start again; a repository link over HTTPS is switched to SSH by itself when the key works, and the GitHub CLI's browser sign-in is refused by the company proxy.
• Lens Studio opens a second window: that is on purpose. The session's window has a coloured border; close it with Leave, not with Lens Studio's own quit.
• The template takes a minute the first time: it is fetched from the samples repository once and kept for the next project.
• Nobody can join: see 3 · Invite teammates and join: it is almost always the network or the firewall.

3 · Invite teammates and join a session
Invite copies a message with the code. Teammates paste it under Join a session; the project arrives over the local network, or through the internet relay when the network does not let your computers connect.
1

Leader: click Invite in the top bar. The invite is copied: the code (LSC-XXXX-XXXX-XXXX-XXXX), the Lens Studio build and the project. Paste it to your team in a message.

2

Teammates: on the start screen choose Join a session and paste the whole message into Invite code: the box picks the code out. Under it: Code looks right, the Lens Studio build next to yours, the layout the session uses, and who leads.

3

Sessions nearby lists sessions announced on your network, with Same Lens Studio build or Other Lens Studio version. It cannot join for you: ask that person for the invite code.

4

Click Join session →. Joining the session lists the steps: the leader's computer prepares the project (saves, commits, pushes and packs it, with the seconds counting), Downloading the project (how much arrived and how fast), then Lens Studio opens your copy in a new window. The download runs between the two computers (over the local network, or through the internet relay), not from GitHub. A computer with no access to the repository (no GitHub sign-in, no key) still gets the project this way and works in the session as usual; a note says so once, and the only thing it cannot do is lead.

5

If joining keeps hanging, cancel it and join again. Your own copy of the project is never touched. After a while a This is taking a long time banner says which step is stuck and what usually causes it.

6

You are in: the session screen with the project, Who’s in session on the right, and your own agents on the left. Your copy is in Documents → LS Collab.

Invite → paste the code under Join a session → Join session. The steps name what is happening.
Join a session: the whole invite message can be pasted; the code is picked out.

If something is off:
• No session with this code or could not connect: Everyone needs CLAD Collab 0.1.4 (the same version): the internet relay only works when both computers have it. On guest and hotel networks that keep devices apart, 0.1.4 switches to the relay by itself (it needs internet on both computers). If it still fails: a VPN off? On a Mac, is Incoming connections (firewall) allowed for node on the leader's computer (Required setup → Permissions)? On Windows, Allow access for Node.js in the firewall window. A phone hotspot for the team always works.
• Other Lens Studio version: joining is refused before anything transfers. Install 5.25.2 and come back; no other build is admitted.
• Join refused: nobody left who can save the project: the session has no leader whose computer can write to the repository. Someone with GitHub connected has to lead (see 14 · GitHub).
• No access to the project's repository from this computer (a note after you joined): the repository is private and this computer is not signed in to it, so you got the project from the leader over the network. Work as usual; the only thing you cannot do is lead. To be able to lead too: the leader adds you as a collaborator on the repository (or makes it public), you Connect GitHub on the GitHub page, then leave and join again. Snap computers only: snapaccess credentials refresh instead of Connect, then leave and join again.
• Your copy differs from the host's commit after checkout … saved before the repository used Git LFS: the message names the files. The leader starts the session again with the current CLAD Collab, which converts them; then join again.
• The leader prepares the project takes long: the leader's computer is saving and pushing a big project; the seconds are shown. It is not your download.
• Downloading the project is slow (a few hundred bytes a second): bad Wi-Fi between the two computers, or one of them on a different network. Cancel, check the network, join again.
• Opening Lens Studio takes a minute or more: the editor is importing the project (TypeScript, asset caches). It is not the transfer.
• Alice is offline since 10:42: the leader's computer went to sleep or off Wi-Fi. You rejoin by yourself when it is back; Stop waiting gives up. Your copy is safe.
• Last join refused at the top of the start screen says what differed. Fix that row (Lens Studio build, extension, agent sign-in) and join again.

4 · The top bar
Invite, Plan and its checklist, How to play, Draw, GitHub, Lens Studio, the bell, the Session menu and Leave. The left end says who you are, who is in and who leads.

From left to right: the logo with a Leader badge under it when you lead; the project name; the glasses of everyone in the session (click your own to change your name, lenses and role); the status (Live · Specs · N objects, Everyone matches or N differ after a check); then the tools.

1

Invite: copies the invite message (section 3).

2

Plan: the team plan (section 9). The label says where it stands: Plan, Plan · Bob is planning, Plan · 3 of 5 done · 2 for you. It stands out when something waits for you. The small arrow beside it opens the checklist: a mark per task, who does it, where it stands, then what is going on.

3

How to play: appears once the plan has tasks; a card with every action of the Lens, on Specs and in the Preview (section 9).

4

Draw: draw on your Lens Studio window; everyone sees your marks (section 11). Keep and Clear float under it while you draw. The button is there only while drawing can work (Lens Studio open, the overlay on your window running); otherwise the Session menu shows a greyed Draw on Lens Studio · Not now with the reason.

5

GitHub: the saved versions of the project (section 14). A dot beside it means something is not on GitHub yet.

6

Lens Studio: brings your Lens Studio window to the front.

7

The bell: the notifications (section 5). Its badge counts what is new and turns violet when something waits for you.

8

Session menu: Windows: the layout toggle (Own layouts / Same layout) and Regroup; Project: Sync everyone to the leader; Leader (only when you lead): Make someone else the leader…, a picker of the teammates whose computer can save to the repository, and Restart Lens Studio for when your editor hangs or stays blank (the session goes on meanwhile); Also here (narrow windows): How to play, GitHub, Lens Studio; This app: Sounds on or off (joins, milestones, notifications) and Keep on top.

9

Leave: leaves the session (section 16). Closing the window asks the same question.

10

In a window under 960 px wide, How to play, GitHub and Lens Studio move into the Session menu, the tools wrap onto a second row, and a Share button appears that opens the right panel. Under 760 px (next to Lens Studio after Regroup) the agent list keeps its names in a narrower column.

11

The Mac menu bar has the same commands: Session (Invite ⌘I, Team Plan ⌘P, How to Play, GitHub ⌘G, Sync Everyone to the Leader, Share Something, Leave Session), View (Lens Studio in Front ⌘L, Draw ⌘D, the layout toggle, Regroup ⇧⌘R, Session Log ⌘J, Keep on Top, Sounds) and Help (CLAD Collab Help, Required Setup, Slash Commands, Export the Session Log), with the Help menu's search field that finds any of them by name. Windows has no menu bar: everything is in the top bar and the Session menu.

The Session menu: layout, Regroup, Sync everyone to the leader, Sounds, Keep on top.

If something is off:
• Everyone matches never appears: the check runs when someone joins and after a sync; N differ names the people in the Sync window.
• Regroup does nothing on a Mac: it needs the Accessibility permission (Required setup → Permissions). It restores Lens Studio's default layout, then puts Lens Studio on the left half and CLAD Collab on the right half of the display, bringing the app to Lens Studio's desktop first.
• The appearance switch (light, dark, system) is on the start screen, not in a session.
• Draw is missing from the bar: it cannot work right now. Open the Session menu: the greyed Draw on Lens Studio line says why (Lens Studio closed, or the overlay not running: the Accessibility permission on a Mac).

5 · Notifications: one list of what happened and what waits for you
The bell in the top bar and the line under the agent list open the same list. What waits for you is marked For you, in violet.

What used to show up as a bubble, a line at the bottom or a word in Activity is in one list. The bell in the top bar opens it; so does the line at the bottom of the agent list (Everyone in sync · 4 people, 2 people need attention), and so does the text of the guide character's bubble. The badge on the bell counts what is new and turns violet when something waits for you.

1

For you · rows wait for you: an agent that needs a decision or an answer, a task of the plan ready to start, a teammate asking for your area, your agent waiting for you to pause, a save to GitHub that failed while you lead.

2

The other rows say what happened: a teammate out of sync (and what differs), something shared, who joined or left, a finished task, a collision between two agents.

3

Click a row to go there: the agent tab, the Share list, the people list, the GitHub page or the banner at the top. Mark all read clears the badge; Escape closes the list; the rows stay.

4

Share: when a teammate shares something while the Share list is not in view, you get a short message at the bottom, a sound, and a violet mark on the Share tab.

5

The sound is the Session menu → Sounds switch (on by default).

The bell: what waits for you first, then what happened. A click on a row takes you there.

If something is off:
• The badge never goes down: rows that wait for you count until they are answered: start the tab, answer the request, read the agent's question.
• No sound: Session menu → Sounds. The window plays sound only after your first click in it.
• Too many rows: the list keeps the last sixty; the session log at the bottom keeps everything.

6 · Left panel: your agents, and your teammates' per person
Each tab is one continuing conversation with your agent, on your computer. Teammates' conversations are grouped under their names; click a name to fold them.

Agents lists your conversations under Yours, then one group per teammate: their glasses, their name and a summary (2 working · 1 needs attention, or 3 conversations). Click the name to fold the group, and again to unfold it. A tab shows its title, the agent, and where it stands: Ready, Working · 12s, Done, Stopped, Idle, or needs you when it waits for an answer; that mark is violet, an error is red. The bottom line says Everyone in sync · N people or 2 people need attention: click it for the notifications.

1

+ Agent opens a new conversation (up to six per person). Its title comes from your first prompt.

2

Right-click one of your tabs: Rename, one of 12 colours (teammates see both), or close it. Colours tell tasks apart at a glance.

3

Click a teammate's tab to read along: their transcript is live on your screen, but you cannot type into it.

4

Hand over: the owner of a tab chooses Hand over in its header to give it to a teammate; a teammate can Ask to take over. The owner answers the Agent request banner. A running turn never jumps computers: let it finish, or choose Stop & give.

5

After a handover the conversation runs on the new owner's computer with their agent, account and model, and the new owner takes over the task's area in the plan too. Earlier turns arrive as a summary. No credentials move.

6

Close a tab with the ✕ in its header; the transcript is kept in the session.

The left panel: yours first, then the teammates' per person; the middle shows the selected one.
Teammates' conversations are grouped per person; a click on the name folds them.
A take-over request stays until the owner answers it.

If something is off:
• A tab stays on Working: press Stop (or Esc in the prompt box). The turn ends with Stopped and the tab is yours again.
• The agent says a tool is no longer available (for example the installer): ask for what you want by name ("install the Motion package", "add UI Kit"); the install tool is offered when the prompt asks for a package or a framework.
• Not now on your take-over request: ask in person; the owner may still be mid-turn.
• Agent not signed in: the start screen's Agent card and Required setup say which agent and how to sign in.
• Done, but a teammate does not see it yet: the Done line says everyone has it once every editor applied the result, or still reaching Zeo while one computer is behind; the notifications say when it caught up.

7 · The conversation and the prompt box
Enter sends, Shift+Enter adds a line, Up and Down recall. The pills under the box set the model, the effort and the mode; the line beside them says whether CLAD and Lens Studio are connected.
1

Type what to build in the box under the transcript and press Enter. Your prompts show as bubbles labelled You; everyone in the session sees them (the people icon in the footer is the reminder).

2

Watch the turn: a Scope line first (what the agent plans to touch), then tool lines and results, a todo list for a longer task, and one end line: Done · 33s · 3 turns · everyone has it, Failed, Cancelled, or a question for you.

3

Shift+Enter adds a line; Up and Down recall earlier prompts and bring your draft back. Paste or drop a screenshot into the box: it shows as a small picture in a chip under the box and goes with the prompt.

4

While a turn runs the box reads Queue a message…: what you type is sent when the turn ends. Stop · esc ends the turn.

5

The pills under the box: the agent (Claude Code or Codex); model · effort (click to change for the next message, the names come from the agent itself); accept edits or plan mode (Shift+Tab switches: in plan mode the agent reads and plans and changes nothing); the context and cost of this tab after a turn.

6

The connection line: CLAD · 75 skills means the extension is set up; MCP · 31 tools means Lens Studio's tools are reachable. Hover either for details.

7

Slash commands at the start of the box: /help, /model, /effort, /goal (a line sent in front of every message of this tab), /plan, /review, /usage, /context, /clear, /resume, /stop, and /btw (what is going on in the project: the plan, who works on what, your editor, sync, the last saved version). The ? beside Agents lists them. Any other /name goes to the agent as its own command.

A prompt and its turn: scope, tools, Done. The pills under the box show the agent, the model, the mode and the connections.

If something is off:
• CLAD · not set up: the extension is missing on this computer. Open Set up this computer (start screen) and run the CLAD extension item.
• MCP · not connected: Lens Studio's tools are not reachable yet: the editor is still opening, or it was closed. Wait for the session window to show Live, or Reopen Lens Studio when the line at the top says it closed. The connection is automatic; nothing to configure.
• The agent asks a question: answer in the same box; the tab shows needs you until you do.
• Not started: needs your decision: someone is already doing the same thing (section 8).
• Waiting for … to be planned first: a teammate's prompt touches the same objects; yours starts when theirs is placed.
• Nothing happens on Enter: the box is empty, or a modal window (plan, GitHub) is open behind this one: close it.
• … is not available to your account: the message is about the model, not your prompt. A model the app picked by itself is dropped on this computer and the prompt runs again on the default model by itself. If you chose the model yourself, pick another with /model, or /model default.
• Keep prompts small and test after each: one interaction, one object, one screen. A follow-up continues the same conversation with its context.

8 · Not colliding: the referee checks your task against the team's
Before a prompt starts, a quick check compares it with what teammates run, finished or own in the plan. Nothing is built twice by accident, and a blocked agent can ask the area's owner.

When you send a prompt, a short planning pass (a few seconds; skipped when nobody else is running anything) works out what it will touch: which objects it changes, what it creates, which assets, and whether it reaches into something shared by everyone. That plan is compared with the prompts already running, what finished in the last ten minutes, and the areas of the team plan.

1

Nothing in common: your prompt starts at once, beside your teammates'.

2

The same object or asset, or the same shared area (project settings, packages, camera, lighting): yours waits its turn behind the earlier one. The transcript says what it waits for.

3

It repeats or overlaps what someone is already doing, or an area a teammate owns in the plan: it does not start. The turn reads Not started: needs your decision, with one sentence saying who is doing what, and three buttons: join Zeo (nothing runs; you are told when their work is done; it reads use theirs when the work is already done), change my prompt (the text comes back into your box), run anyway (it starts; everyone is told two agents may build the same thing). The other person is told too.

4

About the same thing as a teammate's recent prompt, without repeating it (an evil Reachy and a cute Reachy): yours starts, with a violet note under it: Also about reachy: Steven asked “make reachy evil…” (running). If yours changes the same thing another way, agree with Steven first. Nothing is held; it is a word in time.

5

Every agent is told what the others own and must not touch, plus a team board in the project that lists what teammates finished. If two agents still touch the same thing, both conversations show a collision warning; the change that arrives last is the one everyone ends up with.

6

Blocked by someone's area: an agent that stops with Blocked because the change needs a part of the plan someone else owns says whose (That is Shin's area of the team plan) and offers ask Shin. Shin sees a banner at the top of the session (Steven asks to work inside your area “Robot low-gravity walking” for: “…”) with Allow for this prompt and Decline. Allowed, your prompt runs again by itself with that area open for this task; declined, you are told: change your prompt, or agree in person.

7

Your own area never blocks you, and taking over a teammate's tab takes over its area with it.

The second prompt does not start: join, change my prompt or run anyway. A blocked agent can ask the area's owner.

If something is off:
• The check takes long: it stops after about twenty seconds and the prompt goes on.
• You sent the same thing twice by mistake: join on the second one.
• Blocked by an area you believe is yours: open Plan and check Who does what; the owner of a task can change it, or hand you the tab. Blocked by an area that is really theirs: ask them from the Blocked line.
• Two people want the same feature on purpose: run anyway on one, or better, split it in the plan first.

9 · Team plan: decide who does what
Everyone adds ideas, the leader's agent drafts the tasks and their areas, the leader sends and, by default, everyone's agents start at once. The arrow beside Plan keeps the checklist.
1

Plan in the top bar opens the team plan. Only the leader starts it (Specsy asks the leader once people have joined); when the leader does, the plan opens on everyone's screen, and afterwards anyone opens it to read.

2

Planning conversation: everyone types ideas and presses Say; they show as Your idea rows with Remove. The leader says what the team wants to build and the leader's agent answers in the conversation: a short question when the goal is unclear, otherwise a draft.

3

Who does what fills in beside it: one task per row with its name, who takes it (people's roles help: a designer the look, a developer the scripts, a 3D artist the models), the prompt the agent will get, and the area it owns (Objects it owns, Folders and files it owns). Two tasks never share an object, a folder or a file. The leader can edit any row, Add a task, use − / + beside a name (one task = one agent), or Start over.

4

Rate ideas: the leader's agent rates every idea so far: uniqueness low, medium or high with one sentence why, Seen before with the Lens or sample it resembles (Open or Look it up), or Not seen before. More ideas adds five ideas that build on the dump, marked as proposed by the agent. Anyone can press both; one question at a time.

5

Send N tasks: only the leader. Next to it, Start everyone's agents right away (on by default): each person's agent starts on its task as soon as the plan is sent; they can stop or steer it from their tab. Switched off, each person finds one tab per task with the prompt filled in and a line above the agents: Start all N, See the plan, Later, and presses Enter in a tab or Start all. A window says Tasks sent (OK, I understand).

6

The checklist: the small arrow beside Plan in the top bar lists the tasks with a mark each (✓ done, ● working, ○ not started, ! stopped), who does it and where it stands, then What is going on: your editor, sync, the last saved version, other prompts running, and Open the plan. Click a task to open its tab. /btw in any agent tab writes the same as a note.

7

Changed your minds? Open Plan again and keep talking: a re-plan. Work that is running or done keeps its person and its area; tasks nobody started can change, move or go; What sending will change lists New, Changed, Moves and Taken out before Send N changes.

8

How to play: once the plan has tasks, the button beside Plan. Make the card asks the leader's agent to write, from the plan and the finished tasks, what the Lens does and how to do each action wearing Specs and in the Lens Studio Preview with mouse and keyboard (a pinch or tap is a left click; a drag is a held left button). The same card for everyone; Make it again rewrites it.

Ideas in, tasks out: the leader sends, and everyone's agents start (or wait, with the switch off).
The checklist beside Plan: a mark per task, kept up to date, and what is going on.
How to play: one card for everyone, written by the leader's agent.

If something is off:
• Plan · Bob is planning: the leader is talking to the agent; your ideas still go in, the leader decides.
• The agent does not answer: the conversation says so after a while. Split evenly makes one task from each thing that was said, shared out evenly, each with a folder and an object of its own.
• Someone joined later: they see the whole conversation and the plan, and the leader can give them tasks.
• A task is in the wrong hands: the leader changes the name in its row; the old tab closes with a note, the new owner gets a fresh one.
• How to play says the agent is not available: the leader's agent is busy or not signed in; try again when it is free.
• Everything started at once and you did not want that: the switch next to Send. Stop in a tab stops its agent; the task stays yours.

10 · Who has the editor
Only one thing writes into your Lens Studio at a time: you, your agent, or changes from teammates. The line at the top always says which.

Three things write into your Lens Studio: your hands, your agent, and the changes arriving from teammates. CLAD Collab lets only one of them write at any instant, so a drag of yours is never interrupted mid-way, and says who it is in one line at the top of the session window.

1

Nothing is writing in your Lens Studio. The editor is free; it is said per computer, since everyone has their own Lens Studio.

2

Your agent is writing (3 changes so far this turn), with Let me in and Stop the agent. Changes from Zeo are arriving when a teammate's edits land.

3

Your agent is waiting for you to pause. You hold a mouse button, type in a field or have a menu open; the agent's change waits for the pause. Let it write lets it through now.

4

Let me in takes the editor: your agent's changes wait until Give it back, or until you have not touched the editor for fifteen seconds. Teammates' changes keep arriving a couple of seconds later than usual.

5

Last turns › opens the last twenty turns with their times and anything unusual ("waited 1.4 s for you").

6

On the Lens Studio window itself a small tag says Your agent is waiting for you or Changes from Zeo are arriving… while it happens, so a click that did nothing is not a mystery.

The editor line: who is writing right now, and the buttons to take it or give it back.

If something is off:
• Not protecting the editor: … with how to fix it: on a Mac the Accessibility permission is missing (Required setup → Permissions); the app then cannot hold your mouse and keys and everything is written at once, as before.
• A click did nothing: it landed during a write and was held back; the tag on the editor says so. Click again.
• The agent reports that the editor was busy: it waited thirty seconds for a pause and gave up cleanly; it retries by itself. Pause for a moment.
• Your Lens Studio closed. At that moment: … names what was writing when the editor went away. Reopen Lens Studio brings it back in the session. Export the session log with that line when you report it.
• The Preview is held by the agent: Let me in takes it back.

11 · Drawing and cursors
Draw on your Lens Studio window; everyone sees it on theirs, on the same row, field or panel. Keep makes a drawing stay as an instruction.
1

Draw in the top bar, then draw on your Lens Studio window with the mouse: everyone sees your marks on theirs, in your colour, for a few seconds.

2

Keep (under Draw while drawing) makes what you draw stay on everyone's editor until Clear: good for "this goes here" instructions. Clear removes every drawing, kept ones too, on everyone's editor.

3

Press Draw again, or Done or Esc on the editor, to stop.

4

Cursors: move the mouse over Lens Studio and teammates see your cursor with your name and lenses, placed on the same thing in their arrangement: your row in the Scene Hierarchy or the Asset Browser, your field in the Inspector, otherwise the same spot in the same panel. When they do not have that panel open, a tag at the edge says Zeo · in Inspector (not open here).

5

A drawing is redrawn around the same thing for everyone, so a circle around a hierarchy row is around that row on every screen.

Draw, Keep, Clear. The marks appear on everyone's Lens Studio.

If something is off:
• Teammates' cursors sit in roughly the right place but not on the row: the Mac needs the Accessibility permission to read the panels; without it cursors are placed by position only.
• Drawings in the 3D Scene view are approximate: each person has their own camera there.
• Nothing appears for a teammate: their Lens Studio window is not the session's window, or the overlay is not running (the line at the top says Not protecting the editor in that case).
• No Draw button: drawing cannot work right now; the Session menu's greyed Draw on Lens Studio line says why.

12 · Same layout for everyone, and Regroup
Choose whether everyone keeps their own Lens Studio panels or follows the leader's. Switch any time from the Session menu.
1

Own layouts: everyone arranges their Lens Studio panels as they like. Cursors and drawings are placed on the same row, field or panel in each person's own arrangement.

2

Same layout for everyone: everyone's panels are arranged like the leader's, so a drawing or a cursor is in the same place for all. Panels someone moves are put back a few seconds later, with a note why (once a minute at most). Which tab is in front in a panel stays personal; window sizes still differ.

3

Switch during the session: Session menu → Own layouts / Same layout. Anyone can switch; everyone reads who did in Activity, and the right panel says One layout for everyone, arranged by Alice.

4

Leaving, or switching back to own layouts, gives each person their own arrangement back.

5

Regroup (Session menu): restores Lens Studio's default layout, then puts Lens Studio on the left half and CLAD Collab on the right half of your display.

One click in the Session menu switches the whole session's layout mode.

If something is off:
• My panels keep jumping back: the session is on Same layout for everyone and someone else leads; ask the leader to arrange, or switch the session to own layouts.
• Regroup needs Accessibility on a Mac (Required setup → Permissions).
• Panels torn off into their own windows are not covered by the shared layout.
• After Regroup the window is narrow: under 960 px How to play, GitHub and Lens Studio sit in the Session menu under Also here; under 760 px the agent list keeps its names; Share opens the right panel over the conversation.

13 · Right panel: people, Share, Milestones, Activity, Setup
Who is in the session, their roles and who leads, Lend my agent, a shared clipboard for links, pictures and files, your milestones, the session's activity, and the environment check.
1

Who’s in session: the count, and open: one row per person with their lenses, a Leader badge, their role when they chose one, GitHub linked or not, and what they are doing. You: your name with a pencil changes your name, lenses and role at once for everyone. Lend my agent on your own row lets teammates run prompts on your computer, with your agent and your Lens Studio, while you are away (Lending my agent while it is on; press again to stop). Follow on a teammate's row shows what they select. The list scrolls when it is long. With one person: Just you so far · Invite. The ⓘ opens Session details (sync, project repository, credentials).

2

Who owns what: each person's parts of the plan, from the team plan, shown once above the people.

3

Share: the team's clipboard. Type text or a link (a link gets a preview card with its title and picture), paste an image (a thumbnail), Attach an image, a video or any file up to 25 MB, or drop files on the panel. Click a picture to see it full size (Copy, Save, Close). Pin to my selection attaches what you share to what you have selected in Lens Studio. Each item has Copy or Save (to your Downloads), Mark done, and Delete for your own. Shared files stay with the session, not in the project.

4

Milestones: a count with a bar (N of 15), the Kick Off, Intermediate and Veteran medals beside Specsy, and the list: Got started, Imported a package, Connected a cloud service, 6 agents, Same ground no collisions, Existing project, Capture ready, UIKit based, Advanced shader, 12 agents, Cross platform, Take over, Clean directory, NDK detected, 3D generation. Teammates' badges show under Team.

5

Activity: what happened, as lines: who joined or left, who is back in sync, who switched the layout, who leads now, an agent that wrote inside someone else's area.

6

Setup: the environment of every computer side by side: Lens Studio build, the extension and its version, CLAD skills, MCP tools, agent sign-in, protocol. A red badge counts real differences. Alone, it is a plain list of what your computer has.

Share: links with previews, images, files, notes. Everything stays with the session.
Setup: what differs between computers, and on which one.
Milestones: fifteen badges, three medals.

If something is off:
• The right panel is hidden: the window is narrow; the Share button in the top bar opens it.
• 0.1.0 @ abc123 (modified) in Setup: that computer runs the app with uncommitted files, not a different version. It is a note, not a problem.
• A row in red in Setup: that person's computer differs on that row (another extension version, agent not signed in); the join is refused until it matches.
• A shared file is missing on a teammate's computer: files are sent on demand; Save fetches it.
• Activity says an agent wrote inside someone's area: tell the owner; the plan's areas are advice to the agents, not a lock.
• You missed something shared: the bell lists it, and the Share tab keeps a violet mark until you open it.

14 · GitHub: saved versions, checkpoints, going back
The project is saved to the leader's GitHub a few seconds after every finished task. The GitHub page shows the versions, who is at which, and lets the team go back to one.

Two kinds of sync, told apart on the page's first line: live sync between your computers (instant; local network, or the internet relay when the network blocks it) and saved versions on GitHub (what the team can go back to). The project always lives in a GitHub repository: a new project needs an empty one, and the leader's computer must be able to write to it (GitHub linked beside their name). GitHub is optional for teammates: the leader's computer saves the versions, and a teammate's page saying You are not signed in to … on this computer next to the leader's GitHub linked chip is normal, not a problem.

1

GitHub in the top bar opens the page. The first line: Everything is saved on GitHub, On GitHub, plus N live changes since the last saved version, N saved versions are not on GitHub yet, or Saved on this computer; GitHub could not be reached … trying again by itself.

2

When versions are saved: a few seconds after every finished task (the version says whose tasks it holds), every fifteen minutes when something changed, when someone joins a changed project, when anyone leaves, right after the lead moved, and when anyone presses Save a version now.

3

The list, newest first: what each version is (Task done: …), when, a marker where GitHub is, not on GitHub yet above it, and each person at the version their copy is at. A Now row on top holds the live changes in no saved version yet.

4

Name a version: it becomes a checkpoint everyone sees, also on GitHub. Name one before every big prompt.

5

Go back here on any version: you are told first what leaves the project (how many versions and live changes, whose work), that nothing is deleted (the current state is saved first and kept on a safety branch), that Lens Studio reopens the project on every computer and that running agents are stopped. Everyone sees it is about to happen, then each person has a line: saving, reopening, getting the version, back.

6

Connect a GitHub account is on the page when this computer cannot save to the repository (also on the start screen under GitHub → Connect, for github.com or your company's GitHub). The line says You are not signed in to github.com on this computer (or your company's GitHub) and whose GitHub linked chips those are, so the chips next to the leader's name are not a mistake. The sign-in runs in the browser: the page shows the one-time code to type, with a link to the page in case the browser did not open; if it fails, the reason shows on the page with Try again. When it is done the session measures again whether this computer can write.

7

Open on GitHub opens the repository in the browser.

Saved versions, checkpoints, going back. Nothing is ever deleted.

If something is off:
• Your GitHub account is connected, but this computer could not push to …: you can read the repository but not write to it. Ask its owner for write access, connect an account that has it, or let someone who can write lead (right-click them → Make … the leader). This is checked before a session starts, so it shows on the start screen, not halfway through.
• Set up over HTTPS and this computer has no sign-in stored for git, or this computer's SSH key is not accepted: GitHub → Connect in the browser signs this computer in to github.com; that is the whole fix. Snap computers only: SSH is what works there: run snapaccess credentials refresh, then start again; a repository link over HTTPS is switched to SSH by itself when the key works, and the GitHub CLI's browser sign-in is refused by the company proxy (the page says so instead of failing quietly).
• Saved on this computer; GitHub could not be reached: no internet, or GitHub is down. Versions are kept on the leader's computer and pushed every minute until it works; nothing is lost.
• A teammate shows an older version: their computer is catching up; Sync everyone to the leader if it stays behind. Catching up (N changes behind) right after someone joined clears by itself.
• Connecting an account: the page shows a one-time code; type it on the GitHub page that opens in your browser (the link is on the page if it did not open), then approve. Nothing else to configure.
• Create one made a public repository: that is what the GitHub CLI creates here. Review credentials in the project before sharing the link.
• The commit author is CLAD Collab: on purpose; each saved version lists the people and prompts it contains.
• The team plan and the Share list belong to the session and are not changed by going back.

15 · When something looks different: Sync everyone, the session log
Normally everything stays in sync by itself. When it does not, Sync everyone puts it right, nobody is asked to reopen anything, and the log tells you what happened.
1

Sync everyone to the leader (Session menu → Project): the window says first that the leader's project is the reference and that nothing of the leader's is changed. Everyone sends what was still on its way, then every project is compared with the leader's: a value that differs takes the leader's, a missing file comes back, a file with other content is replaced, and a file only one person has is delivered to everyone (it is their work that never arrived). One row per person with a clock and a clear result: Everyone matches the leader. Anyone can press it.

2

Nobody is ever asked to reopen the project, and the app never does it by itself. Lens Studio takes almost everything from a teammate in place; what one editor cannot take in place (a folder packed back into one package file, an asset it still lists after a rename or removal) is left out of what the session compares and is in order the next time that person opens the project. A teammate's script that their agent is still writing is simply compiling. The only reopen left is the team's own Go back here on the GitHub page, shown with its progress.

3

An asset the leader's Lens Studio still lists after a rename or removal holds nobody: everyone else's copy is fine, the session says so, and that asset is left out of the comparison until the leader next opens the project. Nothing to do.

4

Done · everyone has it on a finished task means every teammate's editor applied the result; still reaching Zeo means one computer is behind, and the notifications say when it caught up. A scene that still looks different after that: Sync everyone to the leader (Session menu) is the way out.

5

Your Lens Studio closed or is not responding (the banner at the top): the line says what was writing at that moment. Reopen Lens Studio, or Restart Lens Studio when it is still there but frozen, closes the editor and opens the project again with its steps shown (Reopening Lens Studio… opening the project: importing …, with the seconds). The first open after a crash can take about two minutes; the session goes on meanwhile and teammates keep working. When you lead, the same banner offers Make someone else the leader: pick a teammate whose computer can save to the repository, and the session moves to them while your editor recovers.

6

The session log, the bar at the bottom: Show opens it in place, with every machine's events, filters by level, source and person, Errors only, Pause while you read, Export (this computer's log to a folder in Documents) and Export everyone's (every machine's log with a merged timeline). Maximize and Minimize (⌘J or Ctrl+J). Send the exported folder with any bug report.

Sync everyone to the leader: one row per person, a clock, a clear result.

If something is off:
• Something differs on one computer after the sync: the window names the person and what differs; usually an asset that editor cannot load. Export the logs and ask a mentor.
• Not synced, by design: the undo history, the Scene camera, and the panel layout unless the session is on Same layout for everyone.
• N files from the host are not assets there, or N files the leader's Lens Studio lists are not in the project any more: the leader's editor still lists an asset that was moved, renamed or removed (four materials did this on 4 December, and every correct copy read not in sync for forty minutes). Everyone else's copy is fine and the app says so, in the words of the thing (PBR 4.mat was renamed or removed, but still shows in Lens Studio here). Nothing to do: that asset is left out of the comparison, teammates stop asking for those files by themselves, and the leader's editor is in order the next time the project is opened.
• A material from a teammate is pink or invisible for a moment: it arrived before its shader. The app waits for that editor to import the shader and writes the material again once so it links; nothing to do. (The session log says material.relink.)
• A script input you set is empty on a teammate's computer: it was set before their editor had compiled the script. The app keeps the value and sets it again the moment the compile ends.
• duplicate of the loaded id in the Logger: Lens Studio imported a file twice: a stale import cache after an interrupted project open (the app moves the old cache aside and the editor rebuilds it), or a rename that arrived while new files were being written (the app now waits for the editor before it moves a renamed file). Nothing to do: the editor rebuilds its cache, and what it could not take in place is in order the next time the project is opened.
• Alice is back in sync in Activity: the health check saw a computer fall behind and catch up; nothing to do.

16 · Leave, pass the lead, end the session
Anyone can leave, the leader too: a version is saved first, the lead moves, nobody loses work. The leader can also pass the lead without leaving.
1

Leave in the top bar (closing the window asks the same). The window says what leaving means right now: Leave the session? The others keep working with the leader; a version of the project is saved first when anything changed. Your copy of the project stays on this computer. With Sync everyone first ticked, the result is plain: You can leave (your copy matches the leader's and your changes are with the session; whoever still differs is named, and their repair goes on without you) or Not everyone matches yet with Leave anyway, which still loses nothing of yours.

2

The leader leaves: Who leads next? One choice per teammate, the app's suggestion first (Carol is suggested: their computer is linked to GitHub). Pick anyone. Then the steps run in the window: a version is saved and pushed, the session is handed over, the new leader saves a version and syncs everyone.

3

The leader's computer just disappears (sleep, battery, Wi-Fi): the next leader is chosen by itself, people linked to GitHub first; the new leader saves a version and syncs everyone, and everyone reads one line in Activity. New people still join with the same code.

4

Pass the lead without leaving: right-click a teammate (their avatar in the top bar or their row in Who’s in session) → Make Carol the leader, or Session menu → Leader → Make someone else the leader…, which lists the teammates who can lead (their computer can save to the repository) and says why the others cannot. A version is saved, the session is handed over, the new leader syncs everyone; you stay as a teammate. The same choice is in the banner when your Lens Studio stops responding.

5

Alone: End the session? You are the only one here, so leaving ends the session; the project stays on this computer and on GitHub.

6

Come back later: join again with the same code while the session runs, or start a new session From GitHub with the repository.

Leave as the leader: pick who leads next; the project is saved first.
Pass the lead without leaving: right-click a teammate.

If something is off:
• Nobody can be chosen as the next leader: no other computer can write to the repository (a teammate who joined without access to the repository is not offered either). Have a teammate Connect a GitHub account with write access first (GitHub page; if the repository is private, its owner adds them as a collaborator), then leave. Snap computers only: snapaccess credentials refresh instead of Connect, then they leave and join again.
• The push failed during the hand-over: it is said; the version is kept on that computer, the project is on every computer, and the new leader pushes when GitHub is reachable.
• You left by accident: join again with the same code; you rejoin where the project is now.
• Several people leave at once: each leave saves a version first; the order does not matter.
• The two titles, in plain words: You can leave means your copy matches the leader's and nothing of yours is lost. Not everyone matches yet is about the others; Leave anyway loses nothing of yours either, their repair simply goes on without you. A teammate's Lens Studio that is not answering never holds you.

17 · Common asks
The questions people ask in the first hour: GitHub and saved versions, synchronization, leaving a session, and how to plan well. One or two sentences each.

GitHub and saved versions

1


[output truncated at 60000 of 74979 characters. Pass a larger max_chars (default 50000) to see more, or use read_page with a ref_id to focus on a smaller section.]