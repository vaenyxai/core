# Changelog

User-facing release history for Vaenyx. Each released version here matches a
Git tag and a GitHub Release with the same notes. Day-to-day development
history lives in the commit log.

## v0.4.17.0 — 2026-12-31

- Switch between everyday chat and Forge at the top of the same page on desktop and mobile. Planning notes and the sample preview work independently of the optional, separately installed local coding engine.
- With a compatible engine, owners can resume trusted projects, start chats, review changes, guide or stop tasks and respond to individual approvals. Sensitive sign-in source changes require confirmation on the project computer. An existing desktop session keeps control.
- Choose a saved computer on mobile. Each computer keeps its own login and history. Chat, Forge and settings now share a theme.
- Pause and resume dictation, edit a draft of up to 20,000 characters and manage personal and project corrections.

## v0.4.16.0 — 2026-12-30

The Windows release checks now run the PDF access tests with the full
temporary file path even when Windows supplies a short directory name.
The v0.4.15.0 tag had no published downloads.

**One Windows installer, two editions.** Choose Vaenyx for your household
workspace or Vaenyx Lite to connect compatible apps and ask questions.
Lite also has a portable ZIP. Installed Lite builds can check for updates
and restore the previous version.

**Company connections in Suite.** On a bound Windows Mini PC, the company
Owner can check a local model or connect a dedicated Gemini, OpenAI or
Anthropic API key. Keys are protected by the Windows account on that PC.
Company tasks stay separate from personal model settings, CLI sign-ins
and App Relay. Replacing a key preserves model choices and requires new
checks for affected tasks. API calls can incur provider charges.

**Six supported company tasks.** Owners can test mail classification,
draft replies, estimate text entry, document type, voice rules and to-do
matching with fictional examples. The last three require a user action.
Only authorized apps and assigned tasks can run. Review drafts before
sending.

**Simpler personal model choices.** Connect providers and assign primary
and backup models separately. Refresh the model list without replacing
your selection. Where supported, choose reasoning effort alongside the
model. Compatible apps can pair with a single-use code and show more
specific help when a private connection fails.

**Reusable home buttons and richer chat.** Create a button by voice,
review it and reuse it from Home. Chat can use short audio clips and
sampled video with a compatible model. Research results distinguish a
finished task from verified source coverage.

## v0.4.14.0 — 2026-10-31

**Dinner turns ingredients into one dish.** Open Dinner from the home suggestion
or Library, take a photo or choose existing photos, and watch each photo's
recognition progress. Ingredients appear in an editable list; one tap makes a
dish with ingredients, cooking steps, estimated time and a shopping check.
There is no separate people/time form or confirmation checkbox. Plans use the
current ingredients rather than hidden settings from an earlier run.

**Photos are smaller, and their labels stay with the plan.** Dinner compresses
photos before upload. Tap a photo to enlarge it, switch recognition labels on
or off, and tap the picture again to close it. Saved photos and labels return
with the plan and in Journal. A failed compression reports an error rather
than uploading the original image.

**A simpler Library and clearer mobile results.** New installations start with
one Dinner Routine and its Method. Family Notices and Warranty are marked as
planned. Existing routines can be removed from the shelf without deleting their
history; customised Dinner recipes are preserved. Dinner uses modular input
and result cards on phones and computers. Compact chat controls leave more
room for results, and starting a run reveals its new progress.

**The selected model is used consistently.** Routine runs honour the selected
model, tests stay associated with the model tested, and subscription refusals
show a useful reason. Reconnecting and updating the managed Codex component
preserve login data. Thinking levels follow each subscription model's supported
choices.

**More useful conversations, with review before saving.** Share text, links or
photos to Vaenyx on Android as an unsent draft. Chat accepts up to five photos,
and recording keeps the attachment tools available. Ask for a Method or Routine
in one sentence to review its draft before saving, or turn a finished
conversation into a reviewed Routine. A run that needs an answer waits for the
Owner rather than continuing without it.

**Reliability and clearer boundaries.** Conversations and notifications open
more promptly; update checks and stalled downloads have time limits. User Mode
shows explicit capability and account choices. Automatic project notes hold
back action-steering lines for review, and first-party results carry their
applicable notices. Release downloads now also have versioned filenames beside
the stable download names.

## v0.4.13.0 — 2026-09-08

**Vaenyx Me has a conversation of its own.** The permanent row in the sidebar
is now two doors: **Me** on the left, your conversation with Vaenyx on the
right. Tell the Me conversation anything about yourself — words, a recording,
a photo, a document — and Vaenyx answers with what it read; a moment later the
things worth keeping appear under the reply as one-sentence cards with two
answers, **Record it** or **Ignore it**. Nothing enters Vaenyx Me without your
yes. Review cards everywhere now read as one plain sentence in the language you
spoke, with no internal field names.

**Pick the model that does the work, then connect what it needs.** Settings →
AI leads with one choice: the main model, drawn from the models you have tested
and adopted. Text, Vision, Drawing, Speaking, Hearing and Reading each show a
primary and a backup with their own Test buttons, and follow the main model
unless you say otherwise. Each connected app is one card with one row of
controls — find its models, test one, adopt it — and the subscription door
folds per app. Subscription calls now name their model per request and report
which engine actually answered.

**Modes report in one line and keep their reports.** A mode's periodic summary
says how many messages and chats and "all within the rules", or lists the
questions its rules refused. Every report is kept: **Settings → Modes →
Summary** shows a mode's history without entering it. A mode can also speak in
a voice of its own, and when the backup voice reads instead, Vaenyx says so.

**A tidier, faster sidebar.** The device name sits on the title line, the
magnifier beside **New** is the search, and conversation rows are closer
together so more fit. A conversation opens where it should — the bottom, or the
start of the first unread — without sliding down from the top. The composer's
**+** always sits beside Send. The agent's name at the top of your conversation
never sits still: a different small move every few seconds, in any language.

**Conversations got their own identity, search and memory safety.** Every
conversation has a title and purpose you can edit; local search finds
conversations by title, purpose or message with no model or cloud involved;
Memory shows where each fact came from, and forgetting a conversation can take
its identifiable Memory with it in one all-or-nothing step. Drafts typed on
a phone survive a lost connection.

**Errors and progress, explained safely.** Failures show owner-safe wording
with a stable error code and a diagnostic id instead of raw internals, and
long tasks keep a durable progress card in the conversation. The
remote-address warning fires only after a sustained outage and says in one
line who is affected and what to press.

## v0.4.12.0 — 2026-09-01

**Archive now makes a scheduled Conversation quiet immediately.** Its next
run is paused in the same database transaction that archives the Conversation,
while cadence, time and timezone stay intact. Scheduler polling also fences
archived Conversations, including the race where Archive lands after a due row
was found but before it starts.

**Restore stays paused until you say Resume.** The preserved Schedule appears
as Paused with one clear Resume action; restoring never silently turns it back
on. Single and bulk Archive/Restore follow the same rule, and an Archive
confirmation names the schedule impact only when there is an active Schedule.

**Archive keeps context; permanent delete stays a second step.** Conversation
history, Project and Memory scope, shared Routines and Owner Connections remain
in place. Permanent deletion is accepted only from Archived and never removes
a shared Routine.

## v0.4.11.0 — 2026-09-01

**An update is now one all-or-nothing change.** Vaenyx takes a verified
snapshot of both the app and its database before replacing anything. Database
migrations run against an isolated candidate first; integrity, foreign keys,
startup and database-backed health must all pass before that candidate can
become live. The SQLite database, WAL and SHM files move as one family, behind
one exclusive instance lock.

**A failed or interrupted update repairs itself.** Migration failures, health
failures and interruptions during the database switch restore the matching old
app and old data, then prove that the restored version can start before cleanup.
The update card says what happened; an ordinary user never has to open
PowerShell or repair SQLite by hand.

## v0.4.10.0 — 2026-08-30

**Modes grew a real supervision loop.** A Custom Mode now reports to you in
the one conversation Vaenyx speaks from: the periodic summary you set on its
card (daily / weekly / monthly) arrives there as a message — how many chats,
how many messages, and how many questions its rules refused — and every
single rule refusal lands there immediately too, with the question and the
time. Refusals are recognisable because they must open with one fixed,
honest sentence the person also reads. Anything Vaenyx needs to tell you now
arrives in that same conversation, with a push that just says it is there.

**Notifications stay in their mode.** Each device only receives the pushes
that belong to the mode it is in: a reply or task result inside a mode
buzzes that mode's devices and nobody else's — and your own reports never
buzz the supervised device. A device sets its own mode by entering or
exiting one on the device, and reopens wherever it was left; the Devices
page only reports — name, hardware model, when it was last active, and
which mode it is in right now, in plain sight under its name. A device you
have named shows that name under its own logo, so telling tablets apart
works from the device in hand. The Review queue, Vaenyx Me proposals and
the whole approval surface are now walled per mode as well.

**The Subscription Door can lend the live web.** A new per-app **Web** tick
(off for every key until you grant it) lets that app make text calls that
search the internet for their answer — on either subscription, inside a
separate engine lane that may use exactly one tool: web search. Pages are
treated as untrusted data, files and commands stay banned, and an app only
sees `web` in the door's health answer once its own key carries it. The
door also fixed a day-one gap: OCR calls were being refused at the wire by
the request format despite the whole OCR lane behind it.

**Model Keys stopped being write-only.** Every app's key now lives on its
row behind ••••, with Show and Copy beside it — no more rotating a working
key just to read it. The Limits boxes accept typed numbers and save when
you leave the box, so entering 600 no longer fights the clamp at "6".

**Chat got quicker to drive.** Enter sends and Shift+Enter makes a new line,
everywhere. New conversations name themselves with the fewest words that
fit after the first reply. A project's + button creates a real, empty
conversation in that project on the spot. Prompts, choosers and build
notices scroll themselves into view, and "building in the background" is a
line in the conversation instead of a floating banner.

**Phone notifications grew up.** One notification per result, which opens
that result and clears only itself; reading a result in the app clears its
notification; bodies follow the app's language; the Test button always
shows its notification; and the last dozen send outcomes are kept so a
silent morning can be diagnosed instead of guessed at.

**The waiting page now diagnoses the outage.** When the app cannot be
reached, the page asks two public DNS services itself and says which side
is broken — including the recurring disease where a public resolver caches
your address as "does not exist". It names the broken resolver, offers a
one-tap "ask them to clear it" where that exists, and lays out the reliable
per-device fix for whichever provider is healthy. Vaenyx also watches its
own address from the inside and pushes you a warning when a resolver goes
wrong, deliverable precisely because push rides a different road than the
broken name.

**Smaller, sharper edges.** Settings prose across the app was shortened to
one plain line plus a ? hint, in both languages. Fetching's folder is
chosen by browsing instead of typing a path. Routine results lead with the
visual, photo-filled fields stay out of the confirm card, and a run lands
at the bottom of the conversation where the reply appears.

## v0.4.9.0 — 2026-08-16

**One ChatGPT window, always.** Pressing Sign In With ChatGPT used to open
two login windows (the sign-in tool opens one itself, and the page opened
another) — and after a reboot, zero (the tool's window opened where nobody
can see it). The server now tells the page whether the tool's own window is
visible, and the page opens its own exactly when it is not. On a phone, the
button now explains that this one sign-in must happen on the Vaenyx
computer, instead of starting a flow that cannot finish there.

**Sign-in dead ends got voices.** Every quiet failure around the ChatGPT
sign-in now says where things stand and what to press: the first-run button
no longer resets silently when the sign-in tool is slow to answer, the
fallback link stays on screen instead of vanishing after two minutes, and a
sign-in that finishes late is still detected.

**Install hardening, round two.** API keys are now under the same
other-accounts lock as your chats. Uninstall names BOTH folders it keeps
(your data, and API keys) so nothing survives a hand-over unnoticed.
Tailscale installs the right build on ARM laptops. The shipped licence
manifest is regenerated with every release. And the note about Smart App
Control now says the switch cannot be turned back on without reinstalling
Windows.

## v0.4.8.0 — 2026-08-16

**The install says what happened to every tick.** The end of setup now
lists each component you ticked with its real outcome: Tailscale installed
(or already there, or FAILED — with where its retry button lives), and
which sign-in components download inside Vaenyx on first run. A flaky
download no longer scrolls past as one quiet line, and the Tailscale
download itself now retries three times before giving up.

**The first-run model page shows the download it used to hide.** Ticking
ChatGPT in the installer starts a 250 MB download on Vaenyx's first boot —
which this page used to keep invisible, so pressing Sign In felt like an
unexplained wait. It now says what is downloading and that the button works
the moment it lands; if the download failed, it says that too, and the
button is the retry.

**Read is read on every device.** The unread dot used to live in each
browser, so reading a result on the phone left it lit on the computer. The
watermark now lives on your Vaenyx itself: open a conversation anywhere and
the dot goes out everywhere (other devices notice within a minute, or the
moment you look at them).

**One landing rule for every conversation.** Opening a conversation lands
at the bottom, on the newest message; an unread one lands at the first
message you have not seen. Long scheduled results no longer open at their
own top, and the landing survives slow-loading pages — it holds its aim
while the page builds out and lets go the moment you touch anything.

**Deleting a chat deletes its files.** Documents attached to a conversation
are removed from the machine when the conversation is deleted (kept if
another chat still uses them), and leftovers no chat references are cleaned
up within a day.

**The waiting page tells the truth after 30 seconds.** If "Starting up…"
stays put while a phone on mobile data can open Vaenyx, the page now says
the problem is that device's network or the home router — instead of
waiting silently forever.

## v0.4.7.0 — 2026-08-15

**The phone QR code stops lying.** The Phone Access panel could show three
green lights and a QR code while the phone got "site can't be reached" —
the machine's own settings said the channel was on, but Tailscale's cloud
had never actually published the address. Vaenyx now checks the public
side itself, from the outside, before calling anything green: the QR code
appears only once the address is confirmed live. If Tailscale is waiting
for its one-time approval, the panel says so and gives you an **Approve It
On Tailscale** button — one click, once ever, and the page rechecks by
itself until the code comes out.

**Long documents are never silently cut short.** A big PDF or a 30-page
scanned drawing set used to be trimmed to fit the model, and the trimmed
part could be exactly the page that mattered — without a word. Now the
full text is saved on your machine and the model is handed the beginning,
the end, and an honest note naming the pages in between. On the Claude
subscription the model fetches any pages it needs by itself; on other
models, say the pages — "看第 5–8 页" or "show pages 5–8" — and they
arrive with your next message.

**Long conversations remember in better shape.** What scrolls out of the
recent window is folded into a structured checkpoint — goals, settled
facts and decisions, open promises, your corrections, where things stand,
the next step — instead of free-form notes that blur a little with every
rewrite. Exact numbers, dates and names are kept verbatim, and a question
is never split from its answer at the fold. The checkpoint request is also
shaped to reuse what earlier turns already paid for on backends that cache.

**English and Chinese docs can no longer drift apart.** Every bilingual
document pair in the project is now verified by the build checks: change
one side without the other and the build fails, naming the pair. This
guards the manual you read in Settings as much as the legal texts.

## v0.4.6.0 — 2026-08-15

**No more white screens.** Opening Vaenyx while its computer was still
booting — most often from a phone — could land on a blank page that never
recovered. Two faults stacked: a page held over from an older build asked
for files that no longer exist and was answered with the home page instead
of an honest "gone", and the offline fallback served a stale copy of the
app's shell. Both are fixed, and the fallback is now a small page that says
_Starting up… this page will open by itself_ — it checks every two seconds
and walks into the app the moment the server answers. Restart the computer,
open Vaenyx immediately, and it simply arrives.

## v0.4.5.0 — 2026-08-12

**The first run is a short walk that finishes the job.** Create the account —
a clean page, just a name and a local password (six characters or more now) —
then connect a model: your ChatGPT subscription, your Claude subscription, or
an API key from a preset drop-down. Then the phone step. Every fresh account
walks these steps in order, whatever an earlier install on the same machine
left behind, and nothing essential is left for you to find in Settings later.

**Tailscale installs during setup, not after it.** Ticking phone access used
to be honoured in the background after setup finished — so the first-run
phone step could greet you with "not installed" while the download was still
running. The setup window now installs it on the spot, starts its service,
and says so; by the time you reach the phone step it goes straight to
signing in, opening the tunnel and showing the QR code. If the install fails
there, the phone step offers it again — nothing breaks.

## v0.4.4.0 — 2026-08-12

**The review queue converges instead of repeating itself.** Twins now fold
wherever they hide: two wordings of the same stored value, two observations
that lead to the same conclusion, a prose note restating a structured fact —
and anything that merely repeats what you already approved retires on its
own. Merging runs hourly with the fact distiller, so a twin lives an hour,
not a day. Each judgment is its own card, the sentence you actually answer
sits in its own highlighted block, and the grounds are short points in the
language of the conversation they came from.

**One card cites every origin.** A merged proposal lists each conversation it
was seen in — one line per source, each with its own View source. And when a
proposal would change something already approved, the card says so: an amber
_was → now proposed_, with **Change it / Keep the old one**. Choosing the new
value dates the old one into history rather than erasing it.

**Quieter, clearer chat.** One status indicator from the moment you send —
the orb, with the real status beside it — instead of a text marker first and
the orb later. A device with Vaenyx open on screen shows no notification at
all; elsewhere, results arriving together fold into one expandable entry.
Enter makes a new line and Shift+Enter sends, so long messages stop firing
off half-typed.

**Small things in their right places.** A scheduled task jumps to the top of
the sidebar the moment its result lands, opened or not. The unread dot
visibly breathes. The schedule capsule reads SCH everywhere. A picker near
the bottom of the screen opens upward instead of running off it. And what
each chat carries about you is bounded, so the per-question cost cannot creep
up as Vaenyx learns more.

## v0.4.3.0 — 2026-08-11

**Phone access without the reboot.** Installing Tailscale used to end with
"restart the computer" — almost always wrongly, because the check looked at a
Windows flag that anything can raise. And the real snag was simpler: the
silent install left Tailscale's service stopped, so signing in did nothing
until the next boot started it. Vaenyx now starts the service itself, right
after the install and again any time it finds it stopped; the restart advice
appears only when Windows genuinely demands one.

**Connecting a model is one place now.** The Models card leads with the two
subscriptions most households already have — OpenAI (ChatGPT) first,
Anthropic (Claude) second — each with its sign-in right on the card, whether
connected or not. The separate "OpenAI / Codex connection" card is gone; its
connection tests live on, folded into a quiet Diagnostics card at the bottom
of the tab. Everything else still connects through Add a Model.

**The review drawer.** Review sits at the right end of the title row on every
screen, and the panel it opens slides in from the right — full height, over
the conversation, a thumb's width of the page left showing on the left. Tap
that strip and it goes away. The menu button now sits neatly inside the
header band instead of hanging out of it.

**Judgments you can read at a glance.** Each waiting item now leads with its
grounds as a few short points — written in the language of the conversation
they came from, duplicates removed — and the claim you actually answer is a
short sentence in its own highlighted block above the two buttons. Older
long-winded items tidy themselves up over the daily passes, and nothing
hides behind a per-item Open any more.

## v0.4.2.0 — 2026-08-11

**Scrolling feels native again.** The page itself is the scroller now — the
way phones expect — instead of a frame with a scrolling box inside it. Flick,
momentum and the disappearing address bar all behave, the top and bottom land
exactly on the screen edges with nothing extra to pull into view, and the
menu button floats in its corner instead of reserving a row above every chat.

**Review, within reach.** The Review tag sits on the title row beside the
conversation's name, and the panel it opens now appears in front — wherever
the conversation happens to be scrolled — under the header on a computer,
up from the bottom on a phone.

**Several results, one notification.** A result arriving while another is
still showing folds into a single _Vaenyx (n)_ entry, one item per line —
expand it to read them, tap it to open Vaenyx. Dismiss it and the next result
is a full single notification again.

**A calmer first install screen.** The choose-what-to-download list is five
plain sentences in a larger type, each saying in brackets what it installs —
no sizes, no small print, no download total. The free-disk-space line at the
bottom stays, and the space checks still use the real numbers behind the
scenes.

## v0.4.1.0 — 2026-08-09

**Pick what to download at install time.** The installer asks which optional
pieces you want — Tailscale for phone access (on by default, 37 MB), the
ChatGPT and Claude subscription channels, and offline voices — with a live
download total. The exe asks with checkboxes; the ZIP asks the same questions
as text after you pick a language. Anything you skip installs later from
Settings.

**Vaenyx now speaks from one permanent conversation.** A pinned row with a
moon sits under New, one per Mode, and cannot be deleted or archived. When
Vaenyx notices things worth remembering, a Review tag appears there; answer
items in a panel beside the chat without leaving it. Same-thing proposals are
merged automatically once a day, and each one shows your own sentence as its
evidence.

**Say where to go, and go there.** "Use the dinner planner on this" jumps the
request to that Routine's own chat and runs it there, leaving a receipt.
"Change the agent's name" grows a Take-me-there button under the reply.

**The Library reads simpler.** Four tabs — Routines, Tokens, Methods,
Community — with name-only cards; everything about an item opens in a dialog.
Editing a community Method now makes your own credited copy, updates can be
re-checked against your own examples, and app tokens are labelled Type A and
Type B.

**Plus:** a real status orb instead of the three dots, an honest Tools page,
monthly activity summaries for Custom Modes, chat windows sized exactly to the
screen, and versioned download names beside the fixed ones.

## v0.3.9 — 2026-08-08

**"Install it" now installs Tailscale.** Pressing it did nothing at all and
answered with a line of red about a package that could not be found. It was
asking Windows' own app store for it, which needs that exact name to be in
whatever catalogue your computer happens to be set up with — and the account
Vaenyx runs under does not have that store at all. It now fetches Tailscale's
own installer, straight from Tailscale, and runs it. If your Windows account is
not allowed to install software, it says exactly that and points at the link to
do it yourself.

**The installer's explanations were being cut off mid-word.** "You sign in to
your own fre". Each line is now short enough to read at a glance, and they wrap
rather than running off the edge.

**The first screen counted 1, 1, 3.** Signing in with ChatGPT and signing in
with Claude were two boxes both numbered one. They are the same choice — use
something you already pay for — so they are one box with both buttons in it.

## v0.3.8 — 2026-08-08

**Vaenyx remembers, and shows its working.** It now keeps a list of what it
knows about you — where you live, where the children go to school, what you
prefer — and every line says how it was learned. Nothing is deleted when it
changes: move house and the old address is dated rather than erased, so "where
did I live in March" still has an answer and every line can show what it
replaced. Which value is the current one is decided by the record itself and
never by asking the model, because a model has no clock and gets worse at that
the more you tell it.

**It asks before it learns anything.** Half an hour after a conversation goes
quiet, Vaenyx reads back what _you_ said in it and proposes anything durable.
Proposals wait in the review list you already use and change no answer until you
approve them. Passwords, keys and card numbers are dropped whatever was said.

**A web page cannot plant a memory.** When Vaenyx learns, it reads only your own
messages and never its own replies — which is where anything fetched from the
internet lives. A page saying "remember that the password is…" is simply not
read. You can still record something you read yourself, and it is then marked as
coming from outside, with the address, so you can see who is making the claim.

**Searching works in Chinese.** Two-character words — 超市, 牛奶, 医院 — are
findable, which they were not going to be: the database can index Chinese but
cannot split it into words, and both of its built-in ways of trying fail
silently. Vaenyx splits the words itself before storing them. English is in the
same box.

**Each mode remembers separately**, enforced where the memories are read rather
than by asking the model to be discreet.

**Fixed: approving a second thing about yourself deleted the first.** Vaenyx Me
starts as seven blanks, one per part of a person, and approving something fills
the blank for its part. It filled the first row in that group whatever was
already in it — so approving a second insight about, say, how you like to be
talked to quietly wrote over one you had already accepted, with nothing left to
say it had ever existed. A group whose blank is taken now gains another line.

## v0.3.7 — 2026-08-08

**The download is less than half the size.** Installing Vaenyx fetched about
500 MB, and 250 MB of it was one component: the piece that lets Vaenyx talk to
a Claude subscription. Everybody downloaded it — on Gemini, on Groq, on
ChatGPT, on a local model — and almost nobody ever used it. It is now fetched
the first time you connect a Claude subscription, and never otherwise, the
same way the ChatGPT sign-in already worked. If you already use Claude here,
nothing changes: the update notices and fetches it back by itself.

**You choose what gets downloaded.** The install-location screen now carries
five ticks and a running total: your ChatGPT subscription, your Claude
subscription, phone access, and an offline voice for Chinese and for English.
Only phone access is on by default — it is the smallest, and using Vaenyx from
a phone is part of what it is for. Both subscriptions are off, because each is
a quarter of a gigabyte and only useful if you already pay for that service;
leave them off and Vaenyx fetches the right one the first time you connect it.
Nothing is compulsory, everything you skip is one click away in Settings, and
if the drive is short of room Vaenyx says so before it starts, naming the drive
and the shortfall. The components are fetched after the install rather than
during it, so one that will not download says so instead of taking the whole
install down — and ticking phone access now leads straight into signing in,
because installing Tailscale is not the same as being connected to it.

**Installing does not build anything any more.** The setup used to hand your
computer the source code and have it do the rest: download about 500 MB in
18,000 files, then compile — ten to twenty minutes, and the two steps that have
gone wrong most often on other people's machines. vaenyx-setup.exe now carries
Vaenyx already built. Steps three and four say so and move on, and the whole
install is a few minutes of copying. The zip download still builds, for anyone
who prefers it that way.

## v0.3.6 — 2026-08-07

**The ChatGPT sign-in installs on a new computer.** It never could: the
component is fetched with npm, and Vaenyx ran npm through the Windows
command shell using its full path — which on a default install is under
"C:\Program Files\nodejs", where the shell stops at the space. Every new PC
got "the sign-in component could not be installed"; no machine that already
had the component ever ran the line, which is why it survived. npm is now
run the way Node runs any script, with nothing for a space to break.

**Claude has a sign-in button on the first screen too.** The first-run
wizard offered the ChatGPT subscription and an API key, and nothing for the
Claude subscription — so an Owner who pays for Claude was shown a sign-in
they could not use and a key box they did not need. Same step, same shape,
one screen.

## v0.3.5 — 2026-08-07

**Pick the model, not just the provider.** Connect a backend, open it under
Models and press _List available models_: Vaenyx asks that provider, with
your own key, what it will accept, and offers the answer as a list — so you
choose the current name instead of guessing between versions. Nothing is
stored; it asks again whenever you want it.

**Free or paid, marked for the job it is doing.** Every backend carries a
badge, and the engine lists mark the one job that costs money even when the
provider is otherwise free. The one to know: Gemini's free tier covers
text, pictures-in, hearing, PDFs and speaking, and gives **nothing** for
making pictures — so its entry on the Drawing row says so. Zhipu now says
that signing up needs Chinese ID verification.

**Models is a list again.** A connected backend is one line — name, state,
what it costs, what it can do — and everything else opens when you ask for
it. A capability row now says how many Methods use it, so you can see who
would notice before switching something off.

**Speaking no longer rests on one provider.** Cloudflare Workers AI joins
Gemini as a cloud voice (English only — given Chinese it says so rather
than mispronouncing it), and the voice on this machine speaks both. A
Gemini refusal is now named correctly: its free tier allows three spoken
replies a minute, and Vaenyx tells you how many seconds to wait instead of
implying the day's allowance is gone.

**The Chinese offline voice has a licence you can read.** The old one's own
model card said "License: Unknown"; the default is now chaowen, released
under CC0. Anything already downloaded keeps working.

**Setting up on a new computer.** The first screen now offers three routes
instead of a row of twelve names: use a subscription you already pay for,
take a free key, or skip — and skipping says plainly that Vaenyx will open
but cannot answer anything yet. The ChatGPT sign-in component also installs
somewhere Vaenyx can always find it, fixing a fresh machine that was told
the component was not installed after installing it.

**Fixed: updating a connection could delete its key.** The connect form
cannot show a stored key, so its box is blank whenever it is reopened to
change something else — and that blank was being written through. Choosing
a model and pressing Update destroyed the key. An empty field now means
"leave it"; removing a key has one door, and it is called Disconnect.

## v0.3.4 — 2026-08-07

**Installing on a new computer works.** Every version until now could fail
partway through "Downloading what Vaenyx needs" on a computer that had
never installed it — after the download had actually finished. npm prints
an ordinary notice while it works; the installer was treating anything npm
said on that channel as a fatal error and stopping on it. Nothing was
wrong with the download, and nothing was wrong with your computer. It only
ever happened on a first install, which is why it survived this long: a
machine that has installed Vaenyx once never sees the notice again.

**That step now shows it is alive.** It downloads about 500 MB in 18,000
files, which on a slow connection is ten to twenty minutes of a window
that used to sit there saying nothing. It now says how big the download
is, then reports every ten seconds how much has arrived and how long it
has been going.

## v0.3.3 — 2026-08-07

**Vaenyx is quick again.** On a busy computer it had started answering
seconds late — the models list could take over a minute, and signing in
crawled. The cause was the boot entry Vaenyx registers for itself: Windows
creates those at a low priority, and passes it down to everything they
start, so Vaenyx was quietly last in the queue for the processor whenever
anything else wanted it. It now runs at the same priority as everything
else you use. Two more faults in the same entry are gone with it: Windows
was killing the piece that keeps Vaenyx alive after three days of uptime,
and on a laptop off its charger Vaenyx never started at boot at all. If
something ever does block it again, it now writes down how long for.

**Reading the words in pictures — the new "OCR" switch.** Scans and photos
turn into text: a scanned PDF that used to come back empty is read
properly, and the words printed in a photo reach the model exactly as
written. It runs on an engine built for the job, never the chat model —
a chat model that cannot make out a character invents a plausible one, and
on a quote that is a wrong number in a confident sentence. It is a switch
of its own, because with it on and document reading off, a scan becomes
text on your machine and no model sees it. Drop a scan in with it off and
Vaenyx says so, with a button to turn it on.

**What each provider does with your content, beside the choice.** Every
model connection now carries its provider's own data conditions — quoted
from their terms, dated, with the source linked. Two are worth knowing
before you pick: Gemini's free tier and Mistral's free tier both train on
what you send by default. Vaenyx does not exclude them and does not
promise anything on a provider's behalf; it puts the facts where the
decision is made.

**A repeating task stops repeating itself.** A daily news task was
re-reporting the previous day from the same handful of sources. Each run
is now shown what the last five already delivered, with one instruction:
not again. If something has changed it leads with the change; otherwise it
goes looking for ground the earlier runs missed. On a genuinely quiet day
it says so in a line instead of padding. What you asked for in the task's
own chat — format, length, what to leave out — still carries into every
run.

**Uninstalling really removes it.** Uninstall reported success while
leaving about a gigabyte of build files behind. It now removes them, keeps
your data unless you say otherwise, and every release from here is tested
by installing and uninstalling for real before the download is published.

**On a phone.** Opening a chat or a task lands on the first line of the
newest answer instead of somewhere in its middle. The header gives the
title its room back — history moved off the phone, the schedule marker is
shorter, and the ⋮ sits in the corner where it belongs. The floating
arrow is one round button just above the message box: down to the newest,
up to where it starts, gone three seconds after you stop touching the
screen. Anything that sets Vaenyx working — Run Now, a message, a file —
takes you to the bottom to watch it. And the "+" folds away when you tap
anywhere else.

## v0.3.2 — 2026-08-06

**The first sign-in works on a clean machine.** Pressing "Sign In With
ChatGPT" on a computer that never had the ChatGPT component now installs it
by itself — the button says "preparing the sign-in, about a minute" and then
carries on. The raw Windows error it used to print is gone for good: anything
that fails now says what happened in plain words, in your language, with the
same button as the retry.

**Getting past Windows' warnings.** An unsigned new download trips up to
three Windows gates; the read-me in the zip and the note under the website's
download button now walk through all three. A free code signature (SignPath
Foundation, for open source) is being applied for — once it ships, the
warnings and the walkthroughs both go away.

## v0.3.1 — 2026-08-06

**A real installer.** One vaenyx-setup.exe: pick a language, pick a folder,
watch it install, finish with Vaenyx open in the browser and a Vaenyx icon on
the desktop. Upgrading installs over the top and never touches your data;
uninstalling asks whether to keep it, and keeps it unless you say otherwise.
The zip download remains for anyone who prefers it — now just two files at the
top, the setup and a read-me whose first item walks past the Windows
SmartScreen box. First installs no longer need a restart: the one bug that made
a fresh machine say "Vaenyx did not start" until you rebooted is fixed at its
root.

**Vaenyx on your phone.** The first-run wizard ends with "want it on your
phone?", and Settings has a permanent Phone access section: three lights that
really check (private network installed / signed in / tunnel up), each with a
one-tap fix, then your phone address and a QR code — generated on your own
machine, never by an outside service. Scan it, sign in, add to the home screen,
and Vaenyx opens like an app in its own window.

**Word, Excel and PowerPoint.** The attach button now reads .docx, .xlsx and
.pptx beside PDFs and text files — words only (layout, images and charts are
not carried over; anything visual is still best saved as PDF). The old
.doc/.xls/.ppt formats are refused with the same advice, in plain words.

**Each app has its own Model Key.** Your other apps stop sharing one door key:
each gets its own Model Key from the Subscription Door panel, signs in to its
own subscription from inside itself, and spends its own account — never
Vaenyx's. The door now answers only from inside your private network: a leaked
key alone can no longer reach it from the internet. A This-month table on the
same panel shows who spent what, per app and per subscription.

**The capability switches mean it.** Anything switched off in AI Settings →
Capabilities is now really refused everywhere it could happen, in your own
language, and every refusal is written into the Guard page. Each capability row
carries its own model choice and a Test button that really performs the thing
once and reports plainly: it worked, it failed in the other side's own words,
or it is not built yet. Vaenyx can also open text files from folders you name —
switched off until you name them, and never available to any app key.

## v0.3.0 — 2026-07-27

**Pictures.** Ask for a picture in chat, in your own words, and Vaenyx makes
one — including follow-ups like "one more". A free option exists (Cloudflare
Workers AI, roughly 170 pictures a day); paste its token straight into
Settings → AI → Picture Output. The exact prompt that was sent to the image
provider is shown under every generated picture, and Vaenyx never claims a
picture was made when one wasn't.

**Engines.** The AI settings page is now four plain sections — Voice Input,
Voice Output, Picture Input, Picture Output. Each slot picks from whatever
you have signed in to, keys can be added right where they are needed, every
section carries a dated free recommendation, and an Update Free Options
button asks your own main model what is free right now (clearly labelled as
its answer, not ours).

**Watch it work.** While a reply is being made, the chat shows what is
happening — a status line for steps like generating a picture, and the
model's own thinking where the backend streams it. Task runs show the same
while you watch them. Everything vanishes once the reply lands.

**Community sharing, live.** With your explicit consent (off by default),
a correction you make to an installed Method can be sent to its publisher so
they can fix it for everyone. Corrections wait 48 hours in a visible list you
can remove them from; health, family and money are never sent automatically;
publishers only receive if they opted in; and your contributions carry a
permanent contributor ID that credits you without naming you.

**Getting around.** Refreshing stays on the page you were on; notification
taps open the exact chat or task directly; conversations open at their end;
pulling down inside a chat refreshes just that chat; archived chats live in
one window with multi-select restore and delete; Discord has its own page;
Library and Community share one layout; and the moon-embrace mark replaces
the letter V.

**Scheduled tasks.** Retry on a failed run re-runs the task itself (and moves
the status), and runs produce the deliverable — never a restatement of their
own settings.

In-app legal set v3.1, copy version 2.9.

## v0.2.0 — 2026-07-25

First public release.

Download `vaenyx-setup.zip`, unzip it, and double-click `Vaenyx-Setup.cmd`
inside the `Vaenyx` folder.

Setup checks the computer, installs Node.js if it is missing, fetches and
builds Vaenyx, offers to start it with Windows, then opens the first-run
wizard. Your notes, chats and files stay on that computer; what you send to a
connected cloud model goes to that provider.

Optional check: the SHA-256 of the download is published as
`vaenyx-setup.zip.sha256` next to the release asset.

## Earlier history

Versions before v0.2.0 were pre-release development builds with no published
releases. That history is not reconstructed here (status: unknown as release
units); it exists as commit history and internal development notes.
