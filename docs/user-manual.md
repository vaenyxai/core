# Vaenyx — User Manual

Everything Vaenyx does, in the order you are likely to need it. One line per
thing: what it is, where to press, what happens.

Read this inside the app: **Settings → Manual**.

---

## Before anything

- Vaenyx runs on **your own computer**. If that computer is off or asleep,
  nothing works — not the phone, not the browser, not the scheduled tasks.
- Your data lives on that computer, under `userdata/`. It is never uploaded
  anywhere by Vaenyx itself.
- The model that answers you is **not** on your computer unless you chose a
  local one. Whatever you type goes to whichever model backend you connected.

---

## 0. What the installer asks

- **Choose your edition** in Windows Setup. Pick **Vaenyx** for conversations,
  memory, tasks and Routines. Pick **Vaenyx Lite** to connect compatible apps or
  ask a question. They install separately. Lite includes its own runtime.
- **Lite** opens a local page. Enter the eight digits from its window. Select
  text or web search, check the app and request number, select a model, test
  it and approve. Tests and requests may cost money. A grant lasts up to ten
  minutes or ten calls. Close Lite to disconnect. Local models support text.
  Search requires a compatible provider. Optional ChatGPT sign-in uses a
  separate Codex component for personal, non-commercial use on this computer.
- **Lite updates** — installed formal builds check GitHub on startup. Choose
  Check for Updates or Restore Previous Lite Version in Start. Review before
  installing. Without a verified publisher, use the official release page.
  Restore switches installed Lite code only. In Lite, expand **Install Full
  Vaenyx** for directions. The Windows Start menu shortcut starts a
  separate installation. The options below apply to the full edition.

- **Choose what to download** — the install-location screen carries five plain
  one-line ticks, so you decide instead of waiting for a mystery download:
  your ChatGPT subscription, your Claude subscription, phone access (installs
  Tailscale), and an offline voice for Chinese and for English. Nothing is
  compulsory, and Vaenyx installs and works with none of them ticked.
- **Only Tailscale is on by default** — it is the smallest, and using Vaenyx
  from a phone is part of what it is for. The two subscriptions are off
  because each is about 250 MB and only useful if you already pay for that
  service; leave them off and Vaenyx fetches the right one the first time you
  connect it.
- **Sizes live here, not on that screen.** For the record: Tailscale is about
  37 MB, each subscription channel roughly 250–300 MB, and each voice 60 MB on
  top of a shared 21 MB speech engine — a second language adds 60 MB, not 81.
  All of it comes on top of the installer you already downloaded, and the
  free-disk-space line at the bottom of the page checks the real numbers.
- **Anything you skip is still one click away** later, in Settings — the same
  buttons, the same downloads, no reinstall.
- **The big pieces are fetched after the install, not during it** — the
  subscription channels and voices download on Vaenyx's first start, each one
  shown. That is deliberate: a component that will not download can say so
  without taking the install down with it. **Tailscale is the exception**: it
  installs during setup itself, so the phone step right after can connect
  straight away.
- **Ticking phone access installs Tailscale; it does not connect it.** The
  first run takes you through signing in with your own free Tailscale account
  and shows the QR code for your phone.
- **The first run is a short walk, in order** — create the account (a local
  password, six characters or more; nothing else on that page), connect a
  model (your ChatGPT or Claude subscription, or an API key from the
  drop-down), then set up the phone: install if it is missing, sign in, scan
  the QR. Every fresh account walks these steps — nothing essential is left
  for you to find in Settings later.
- **Not enough disk space** — Vaenyx says so before it starts, names the drive
  and how much is short. It checks two drives when they differ: where Vaenyx
  goes, and the Windows drive the downloads unpack through.

## 0b. What Vaenyx remembers about you

- **Settings → Vaenyx Me → What Vaenyx knows** is the whole list. One line per
  thing, and every line says how it was learned: from a chat, added by you, or
  taken from a page with the address it came from.
- **Nothing is deleted when it changes.** Move house and the old address is not
  erased — it is dated. That is why "where did I live in March" still has an
  answer, and why **History** on any line shows what it replaced.
- **Forget** dates a memory rather than removing the record, so a memory can
  never quietly vanish.
- **Open Sources** on a learned item to see every Conversation or other source
  that supported it. An available Conversation opens at its source message.
  **Exclude future learning** stops that Conversation from creating or
  re-creating candidates, even after restart; it can be allowed again later.
- **Preview forget** shows exactly which learned items would leave current
  Memory and which stay. An item stays when another independent source supports
  it, and old data whose source cannot be proved is labelled **Source
  unavailable** and is never bulk-forgotten on a guess.
- **It asks before it learns.** Once a conversation has been quiet for half an
  hour, Vaenyx reads back what **you** said in it and proposes anything durable.
  Proposals wait in the same review list as everything else and change no answer
  until you approve them.
- **It never learns from a web page.** Vaenyx only reads your own messages when
  it does this, never its own replies — which is where anything fetched from the
  internet would be. If a page says "remember that…", it is ignored. You can
  still record something you read yourself; it is then marked as coming from
  outside, with the address, so you can see who is really making the claim.
- **Passwords, keys and card numbers are never kept**, whatever a conversation
  contained.
- **Search works in Chinese and English**, in the same box.
- **Each mode keeps its own.** What is remembered in one Custom Mode is not
  visible in another, or in User Mode.

## 1. Starting and stopping

- **Start it** — double-click the **Vaenyx** icon on the desktop (the
  installer puts it there), or `Vaenyx-Start.cmd` in the Vaenyx folder — same
  thing. It also starts by itself when the computer boots.
  When you double-click, Chrome chooses the profile. If the launcher cannot
  find Chrome, it opens your default browser.
- **Open it** — a browser at `http://localhost:3000` on that computer, or the
  remote address on your phone (see _Using it away from the computer_).
- **Stop it** — Settings → System → **Stop Vaenyx**. Or close the window that
  the launcher opened.
- **Restart it** — Settings → System → **Restart**. Takes about ten seconds;
  the page reconnects on its own.
- **Sign in** — your Owner name and password, made the first time you ran it.
- **Forgot the password** — there is no reset. Restore from a backup, or start
  a fresh instance. **Warning:** This is the one thing nobody can undo for you.
- **Remove Vaenyx** — Windows Settings → Apps → **Vaenyx** → Uninstall (if you
  used the installer). It asks whether to keep your data; keeping it is the
  default, so installing again later brings everything back.

## 2. Updating

- **Page updates** — On launch, on return and regularly while visible, Vaenyx checks the version on the current computer. Tap the update banner to refresh after saving your work. Installing a release on a different computer does not change this page.
- **Update Channel** — Settings → User Settings → Update Channel. Choose separately on each computer. Stable (default) checks for stable releases only. Beta includes published previews, which may be unstable. Switching back waits for a newer stable release without downgrading. The mobile app still updates through its store.
- **Check and install** — **Save & Check** saves the channel and checks availability. Look for a version in the sidebar after login or select **Check For Updates**. Review the version before choosing **Install & Restart**. Check again if the download stops, the version changes or verification fails. Development checkouts only preview the feed and use the local deployment script.
- **A banner appears at the bottom** when a newer build is ready. It never
  refreshes by itself while you are typing.
- **If an update cannot finish**, Vaenyx restores the matching old app and old
  data automatically, checks that the restored version can start, and tells you
  what happened. You do not need to repair the database or open PowerShell.

## 3. Chatting

- **Home** — type a question and press **Send**, or use **Talk**, **Camera**, **Photos** or **File**. Voice and photo controls appear when their engines are connected.
- **Talk** starts dictation. Allow microphone access. Pause and resume as needed. Stop Dictation finishes the grey draft. Edit it, then press Send. Up to 20,000 characters per message. Split longer drafts before sending. Cancel discards untouched segments from this recording. Like a typed draft, unsent dictated text is saved in this browser on this device for up to 14 days. The draft contains no dictation audio or learning markers. Silent segments are skipped. If transcription fails, choose **Retry**, **Keep Text** (when text is available) or **Cancel**. Check for missing words before sending.
- **Dictionary** shows personal terms and, in a project, project terms. Replace selected dictated words or delete and retype in place. Yellow pairs are learned on successful send. × skips learning without undoing the text. Delete entries here. Local speech recognition reviews audio automatically. Optional cloud review consumes additional allowance and may cost more. Vaenyx does not save dictation audio. Dictionary corrections and learning skip a sentence flagged as private and the sentence on either side. Check names, numbers and instructions before sending.
- **Talk Back and Forth** resumes listening after a spoken reply. Tap End to stop.
- **My Lists** — try “Make a shopping list, eggs, milk”. Check the preview and save. Tick an item, remove one or undo your last change. You can keep 12 lists with up to 100 items each. Lists are stored on your Vaenyx computer separately for each Mode. Reload if another device edited first. Spoken entries use the configured hearing engine.
- **My History** opens earlier chats in this Mode. **My Schedule** shows recurring work. Check the task and adjust the time. Confirming runs it once now, then repeats on the computer’s local clock. Cancel to change the request. Each run can use model credit.
- **Enter sends; Shift+Enter makes a new line** — the usual chat convention.
  While typing Chinese, Enter picks the candidate word and never fires the
  message. On a phone, the Send button is the send.
- **An unfinished message survives a reload** — text and selected photo or
  document are kept only in this browser for up to fourteen days. They return
  only in the same account, Mode and Conversation (or task), with a **Draft
  recovered** notice; Vaenyx never sends them by itself. Press **Discard** to
  remove one. A selected attachment is not uploaded until you press **Send**.
  Signing out, or deleting its Mode or Conversation, removes the matching local
  draft. If device storage is full, the text is still kept and the notice names
  any attachment that could not be recovered.
- **Answer a decision with one tap** — when Vaenyx genuinely needs your choice,
  the reply may show two or more large answer buttons. Tap one, type your own
  answer, or press **Skip**. The first answer is the recorded one even after a
  reload or on another device; a double tap cannot submit it twice. Skip stays
  visibly skipped and is never treated as approval. Any action that normally
  needs confirmation still needs that confirmation.
- **Speak instead of typing** — the microphone button. Needs the **Hearing** row
  switched on with an engine (Settings → AI Settings → Assign).
- **Hear the answer** — tap **Listen** under the reply. It reads
  a summary, not the punctuation. Vaenyx speaks back on its own only when you
  spoke to it. With **Speaking** switched off (AI Settings → Assign) the
  button is not there at all — replaying a voice message you recorded yourself
  still works, because that is your voice, not Vaenyx speaking.
- **"Do it like this from now on"** — after Vaenyx has done a job in a
  conversation (and you corrected it, if needed), say so in your own words
  ("以后都这样做" works too). Vaenyx drafts a Routine from what actually
  happened — your corrections included — and shows it: what it will do, what
  you give it, the corrections it keeps, its steps and Capabilities. If
  something essential is unclear it asks one question first; skipping it saves
  nothing. You can also choose **⋯ → Save as a Button** under the latest reply in a regular chat.
- **Make a button** in the main workspace. Tap **Talk** and say “Make a button to translate what I say into English”. You can also type. If you just say “Make a button”, Vaenyx asks what it should do.
  - Check the name, what it does and what to give it. Change the name if you like. **Show Steps** has the details. **Cancel** creates no button.
  - **Add to Home** saves it and puts it on Home if there is room. **Save in My Tools Only** skips the shortcut. If Home is full, use **Edit Home** to pick your shortcuts.
  - Tap **Use It Now**, or open the button later on Home. Speak or type your next sentence. Tap **Home** to return. Use **Listen** to hear the answer again when Speaking is on.
  - Saving a button does not start a schedule. You can still request a Method by name and review it before saving.
  appears in the Library until you press **Save**; **Cancel** leaves nothing.
- **Send music or video** — In regular chat, choose **File**, pick one audio or video clip and send with or without a question. Try WAV, MP3 or MP4 (H.264/AAC) with sound. Browser decoding is required. Limit 2 minutes and 64 MB. Your browser sends mono audio and up to 24 evenly spaced video frames to the selected ChatGPT subscription model through Vaenyx. This uses your subscription allowance. Enable Voice Input and, for video, Vision. First use may download the Codex media component. Incompatible models stop without switching or using a metered API. Sampling can miss brief events. Server media files are temporary. Reattach to analyze again. Unsent drafts follow normal draft storage rules.
- **Send a photo** — use Camera or Photos with a connected vision engine.
  You can send a photo on its own. You do not have to
  describe it — a photo with no words at all is a complete message.
- **Share into Vaenyx (Android)** — with Vaenyx installed on an Android phone,
  it appears in the system **Share** sheet. Share a PDF from a mail app, a link
  from the browser or a few photos, pick a recent Conversation, find one by
  name or start a new one, and it lands there as an unsent draft — nothing is
  sent until you press Send. A share made while signed out waits for sign-in;
  it goes only into the mode this phone is in. Anything a message cannot carry
  (an unsupported file, more than five photos, a second document) is named
  with the reason. iPhone does not let web apps receive shares yet — use the
  camera and document buttons there.
- **Send several photos at once** — take or choose up to five, one after
  another (the picture button can pick several in one go). Each waits above the
  message box as a thumbnail with its own ×; one Send carries them all with your
  words, and the reply answers about the whole set. A Routine's conversation and
  a task still take one photo per message.
- **Phone versions** — Open **App Info** on the connection screen to see the phone build and check for updates. Settings in Full shows the computer version.
- **iPhone and iPad microphone** — tap the microphone in your connected workspace and allow recording when iOS asks. You can still type if you decline. Your computer may send the recording to its configured speech provider.
- **Android microphone** — tap the microphone, check the paired address and
  allow recording when prompted. Denying access leaves text and file selection
  available. Leaving the app stops listening. Check your draft when you return. The paired computer may use its selected speech provider.
- **Mark things on a photo** — ask, in your own words, to point something out.
  Dots and names appear **on the photo you sent** — the reply does not repeat
  the picture. The layers button on the photo turns the marks on and off.
- **Look closer** — tap a photo for fullscreen; pinch to zoom. The marks and the
  layers button come with it.
- **Send a document** — the document button. It takes PDFs, plain-text files
  (.txt, .md) and Word, Excel or PowerPoint files (.docx, .xlsx, .pptx); one
  button, and Vaenyx sorts out how each kind is read. From an Office file the
  **words** are read — layout, pictures and charts are not — so if the point
  of the file is visual, save it as PDF, which is read as pictures. The old
  formats (.doc, .xls, .ppt) are not readable — save as PDF or as the modern
  format and send that.
  - Over ten pages, Vaenyx asks first and tells you the page count, because long
    documents cost real money on a paid model.
  - **Very long text never gets silently cut.** When a document's words are
    too many to hand the model whole, Vaenyx saves the full text on your
    machine and hands over the beginning, the end, and an honest note saying
    which pages sit in between. A model that can use tools (the Claude
    subscription) fetches any pages it needs by itself; on other models,
    just say the pages — "看第 5–8 页" or "show pages 5–8" — and they arrive
    with your next message.
  - **Deleting a chat deletes its files.** Documents attached to a
    conversation are removed from this machine when the conversation is
    deleted (kept if another chat still uses them), and any leftover no chat
    references is cleaned up in the background within a day.
  - With **Reading** switched off (AI Settings → Assign) the file is
    refused at the door, and Vaenyx names what stopped it: the switch on that
    row, or the mode you are in, which is not a switch and not one you can
    reach from inside.
- **Stop a reply** — the **Stop** button while it is answering. It stops at once.
- **Switch model or thinking level** — the two pickers under the message box.
  They apply to this conversation only. The levels are the ones the chosen
  model itself offers — Codex models go from Low to Extra High, Claude from
  Low to Max — and a model with no levels (or a key-based model, which Vaenyx
  does not send a level to) shows no level picker.
- **Name and describe a Conversation** — open its ⋮ menu → **Edit details**.
  The title is required; the optional one-line purpose helps you recognize and
  search for it. Purpose is organization text only — it is never a hidden
  instruction to the model. Clear the purpose field to remove it.
- **Archive or delete a chat** — the ⋮ menu at the top of the chat.
- **Archive makes a conversation quiet without erasing it.** Its history,
  Project, Routine and memory scope stay attached. If it has an active
  Schedule, the confirmation says so and Archive pauses future runs at once
  without losing the cadence, time or timezone. Restore brings the
  Conversation back but leaves that Schedule paused; press **Resume** on the
  task or **Activity → Scheduled** when you want it running again.
- **Permanent delete starts in Archived.** Before anything is removed, choose
  either **Delete Conversations only** (keep approved Memory) or **Delete and
  forget identifiable Memory**. Neither is preselected. The preview names what
  will be forgotten and what stays because another or unavailable legacy
  source remains. The chosen transcript and Memory change succeed together or
  neither does. Shared Routines, manual Project Memory, Project instructions
  and Owner connections are never removed by this choice.
- **Search old Conversations** — press the magnifier beside **New**
  (or `Ctrl/Cmd + K`), type keywords, or put an exact phrase in double quotes.
  Search checks titles, purposes and messages. Results include active, pinned,
  Inbox and Archived Conversations; tap one to open the match. Search stays on
  this computer and uses no model or cloud service. User Mode can search the
  Modes it supervises; a Custom Mode can search only itself. Opening an
  Archived result does not restore it.
- **Unread** — the coloured dot beside a conversation breathes when there is
  something new in it. Read is read everywhere: open it on the phone and the
  dot goes out on the computer too (the computer notices within a minute, or
  the moment you look at it again).
- **Where a conversation opens** — at the bottom, on the newest message, in
  every conversation. The exception is an unread one: that opens at the
  first message you have not seen, so you read forward from there.
- **What it remembers** — the most recent thirty-odd messages in full (a
  question and its answer are never split apart), plus a structured running
  checkpoint of everything before that, plus your approved _Vaenyx Me_ facts.
- **Looking things up** — whether it really goes and looks depends on which main
  model you are on. Only the ChatGPT (Codex CLI) and Claude subscriptions search
  the web today; every other model answers from what it memorised when it was
  trained, and sounds just as certain when that is out of date. The **Web**
  switch (AI Settings → Assign) ships **on**, and switching it off does not
  stop those two searching in an ordinary chat — it stops Methods and app keys.
  Both of those are said on the card itself; _AI Settings_ below has the whole
  of it.
- **Files on your computer** — Vaenyx reads nothing on this computer unless you
  switch **Fetching** on _and_ name the folders it may look in (Settings → File Access). Both are needed: the switch on its own, with no
  folder named, still reads nothing at all. Once you have named folders, only
  what is inside them can be opened, text files only — nothing else on the
  machine is offered to a model. It ships switched off with the list empty.

## Forge workspace

- From the owner chat, switch between **Vaenyx** and **Forge** at the top. Finish voice input first. Switching keeps both drafts on this page.
- With a compatible Forge engine running on the selected computer, open a trusted project and resume a conversation or choose **New Chat**. The engine is installed separately. If the older desktop app is busy, finish there first and reconnect.
- Choose **Ask** or **Code** and send once. Follow progress, add guidance or stop the task. Review each proposed action before approving or declining. Confirm sign-in source changes on the project computer. If a request loses its connection, check progress before submitting anything again.
- On a phone, use the folder icon to switch projects. Each saved computer has its own owner login, projects and history. Open the matching computer to continue its work.
- In **Planning Notes**, available even when the engine is offline, choose **+** beside **Projects**, name the project and choose **Create**. On a phone, open the folder icon first. Use **New Chat** for another set of notes.
- **Add Note** keeps a note in that thread. **Copy Notes** copies the thread and the current draft. Copy what you need before reloading, leaving the workspace account or signing out. Notes live only in this open page.
- **Sample Project** illustrates a design and its changes. Forge planning does not read a repository, run code or contact an AI model.

## 4. Projects

- **Projects are optional organization** — start chatting without making or
  choosing one. Every ordinary new Conversation starts in **Unsorted**, which
  has no shared Project Memory or instructions.
- **What a Project is** — a shared context boundary for related Conversations,
  with its own Memory, standing instructions and files. It is not another kind
  of work item.
- **Manage Projects** — Settings → **Organization**. Creation, names,
  instructions and Memory all live there; Vaenyx never creates or renames one
  without your explicit confirmation.
- **Vaenyx's automatic notes** — as you chat in a Project, Vaenyx keeps short
  background notes about your preferences for it. They are notes, not orders:
  your own messages and your instructions always win. Ordinary preferences
  ("reply in Chinese") update by themselves. A line that could lead to an
  action — a link, payment or bank details, an amount to pay, an email address
  or phone number, account or login details, or a direction to send, share,
  buy or click — waits in your Inbox (**Review** on the main conversation) with
  the Project's name, the exact line and a link to the conversation it came
  from. **Approve** adds it; **Reject** keeps it out, and that conversation
  cannot propose such lines for the Project again. The notes show who changed
  them last, and **Restore Previous Version** puts the earlier version back.
- **Organize an existing Conversation** — its ⋮ menu → **Move to group**.
- **Inbox is separate** — the protected Conversation under **New** is not
  Unsorted and is never filed into a Project.

## 4a. The conversation Vaenyx speaks from

- **Top of the sidebar, under New**, with a moon on it — the right two thirds
  of the split row; the left third, **Me**, is the Vaenyx Me conversation. It
  is always there and it cannot be deleted, archived or duplicated.
- **Its title moves.** The agent's name at the top of the conversation plays a
  small animation, a different one each time, in any language. A device set
  to reduce motion shows it still.
- **One per Mode.** A Custom Mode has its own, and nothing crosses between them.
- **A number appears on it** when something needs you, and only then. Opening
  the conversation does not clear it — looking is not the same as handling.
- **Tap the number** to answer the items beside the conversation, without
  leaving it. The chat stays exactly where it was.
- **It is a real chat.** Type in it like any other.
- **Ask to open or change a setting** ("rename the agent", "open phone
  access") and a **Take me there** button appears under the reply. Tapping it
  jumps to the right screen; nothing is ever changed for you, and ignoring the
  button costs nothing.
- **Ask to use a tool** in an ordinary chat. When Vaenyx recognises it, the result appears alongside your question. You can keep talking here. A dedicated tool button still opens its own workspace.

## 5. Vaenyx Me

- **What it is** — facts about you that Vaenyx has noticed, which it then uses
  in every chat.
- **Where** — the **Vaenyx Me** screen, and the **Me** door on the left of
  the permanent row in the sidebar.
- **Tell it yourself** — the **Me** door opens a conversation of its own. Put
  in anything about you: words, a recording, a photo, a document. Vaenyx
  answers with what it read, and a moment later the things worth keeping
  appear under the reply as cards — one sentence each, **Record it** or
  **Ignore it**. Nothing enters Vaenyx Me without your yes. The conversation cannot
  be deleted or archived; **Profile** in its header opens the screen.
- **Nothing is used until you approve it.** Each one leads with its grounds —
  a few short points, written in the language of the conversation they came
  from; for a fact, the sentence you actually said — then what Vaenyx made of
  it. Two answers: **Record it**, or **Ignore it**.
- **Every ground line can open its source.** A merged proposal cites each
  conversation it was seen in — one line per origin, each with its own View
  source.
- **A change shows as a change.** When a proposal touches something already
  approved with a different value, the card reads _was → now proposed_ and
  the buttons become **Change it / Keep the old one**. Choosing the new value
  dates the old one into history — never an erasure.
- **Listed by day**, newest first, so it reads like a diary rather than a pile
  of work.
- **Each Mode only ever learns from itself.** Nothing said inside a Custom Mode
  becomes a proposal about you.
- **Remove one later** — the same screen; delete it.
- **Add one yourself** — the manual form on that screen.

## 6. Methods and Routines

- **Keep modular layouts** — renaming a Routine preserves its module layout, table columns and translated labels. If Dinner was saved by an earlier editor and reverted to a plain chat, use **Edit → Use Dinner Modules → Save New Version** to restore its module page. Historical results keep their saved presentation.
- **Organise Routines** — new installs include **Dinner**, **Family Notices** and **Warranty**. Choose old items in **Organise Library**, then **Remove Selected From Library**. They move to **Removed**, where you can restore them. This only organises the main shelf: Methods, chats, photos and results stay; existing conversations and schedules are not stopped. The local server saves this choice for both phone and computer. Updates add the two new packages once without replacing custom packages or restoring items you removed.
- **Edit Home** — in User Mode, choose your own Home or a family Mode. Pick up to six favourites, change their order, choose a symbol and turn examples on or off. Save to the named Home. Buttons stay in order across devices. Family Modes use their selected tools within the existing permission limits. Editing a layout does not display family lists. Removed packages stay off Home. Entering text or attaching a file keeps the focus on your draft.
- **Family Notices** — open the suggestion or Library item, photograph/upload a notice or paste text, then choose **Organise Notice**. Separate cards show dates, places and preparations. Missing or ambiguous details are marked for checking; nothing is sent or added to a calendar.
- **Warranty** — add a receipt, product label or manual, then choose **Organise Records**. Product details and explicitly stated warranty terms become a reference card. It does not decide eligibility or invent expiry dates. Use the optional corrections section for details you know.
- **Household sources** — both Routines accept up to five JPG/PNG/WebP, PDF, TXT or Markdown files, 20 MB each. Images use Dinner's compression and annotation viewer. Reading starts automatically; expand a source card to correct the extracted text or retry. A source can contain up to 12,000 extracted characters; larger documents require relevant excerpts. Scanned documents need OCR enabled; scans of ten or more pages require a shorter file or pasted text. Originals remain available with saved records. Source quotes can be expanded beside result fields; unmatched quotes are marked for review.
- **Household history** — input and result modules sit side by side on computers and stack on phones. Journal and Gallery retain previous runs; **Correct & Rerun** restores their sources. Changing inputs marks the previous result as stale. Generation uses the selected text model, and failed requests keep inputs. Unsubmitted edits survive tab switches, but not leaving or refreshing the conversation.
- **Camera and album** — in Dinner, **Take Photo** requests the phone’s rear camera; **Choose Photos** opens the album with multiple selection. Desktop browsers may show a file picker for Take Photo. Each photo shows compression, upload and recognition progress, then adds the recognised ingredients to the editable list.
- **Dinner** — open the Dinner suggestion on New, or **Library → Routines → Dinner → Start This Routine**. Photograph or type ingredients, then press **Plan My Dinner** to generate one dish. No servings/time form or confirmation checkbox is required. The result estimates yield and cooking time from the ingredients; new plans do not silently inherit hidden conditions from old saved inputs.
- **Dinner photos** — choose JPG, PNG or WebP up to 20 MB each (five photos total). Before upload, each Dinner photo is re-encoded as JPEG, at most 1280 pixels on its longest edge and 600 KB. If compression fails, the original is not uploaded. Recognition fills the ingredient list automatically; edit it if needed, then plan directly. Tap a thumbnail to enlarge it, tap the enlarged photo to close it, and use the small layers button to hide/show recognised labels. Newly saved dinners retain the photo labels in Plan Dinner and Journal. If recognition fails, type the ingredients or remove the photo and retry.
- **Phone layout** — long identifiers wrap inside chat records. The chat header uses less space and omits a Routine label identical to the title. Below the composer, one row shows the current model and thinking level; tap it to expand the existing provider, model and thinking choices, then close it to fold them away. Confirming Run brings the latest progress into view. The modular Dinner stacks on phones and uses side-by-side input/results on computers, with distinct result cards. A newly confirmed dinner run from Chat also becomes the current result in Plan Dinner.
- **Dinner results** — see quantities, estimated yield/time, available ingredients, things to buy or check, and numbered steps for one dish. Changing the ingredients marks the previous result as out of date; **Plan Dinner Again** creates a new saved result. **Journal** and **Gallery** keep previous runs; **Correct & Rerun** brings a saved input back into the planner. Shopping ticks are an optional result checklist. Photo reading needs a connected Vision model; typing works without it. The selected text model generates the dish. Failed generation keeps the inputs. Unsubmitted changes stay while switching planner/history tabs, but are not saved when leaving or refreshing.

- **Method** — one small job Vaenyx knows how to do, described in plain steps.
- **Routine** — a finished thing you use, made of one or more Methods. It looks
  like a chat that grows extra buttons (Journal, Gallery) as you use it. When a
  run was fed a photo, the result leads with that photo — marks and all — and
  the text follows it.
- **A picture of the result** — a Routine can also draw what its outcome looks
  like: the finished dish, the tidied room. Open it in the Library, press
  **Edit**, and write what the picture should show under **Result picture**
  (or just say so in its chat). Every run then leads with a freshly generated
  picture. It needs a drawing model connected; without one the result simply
  arrives as it always did, and nothing ever waits on a picture.
- **Earlier household results** — existing installations of **Receipt Record**,
  **Warranty & Manual Record**, and **Material Takeoff Check** remain usable; new installs no longer add them by default. Their tables keep
  each important value beside its source and certainty. Receipt records are for
  organisation, not tax/accounting advice; warranty records do not decide your
  legal rights; takeoffs are preliminary and must be checked by a competent
  person before ordering or building. The line under each result is fixed
  wording from Vaenyx's legal copy, the same every time and never written by
  the model — results saved earlier show it too.
- **Fix or repeat a result** — on a result made by the current version, press
  **Correct & Rerun** to reopen its original confirmed fields, or **Rerun** to
  repeat the exact input. A correction makes a new Journal entry and Gallery
  result; the old record stays unchanged. Corrections teach only that Routine's
  local input parser and never rewrite its Method.
- **Make one** — describe what you want to do. Check what the tool needs before saving it. Saving a tool leaves scheduling off.
- **Improve one** — just say so. In the Routine's own chat, say what should
  change ("give me three options from now on") and Vaenyx tells a change apart
  from content to run on — when it genuinely can't tell, it asks with a big
  two-way choice instead of guessing. Or say it in the main chat ("make the
  dinner planner list what's missing"). The proposal opens right there with a plain-language
  summary and the changed lines, with **Try It First** (a real run that writes
  nothing) and a Confirm button; nothing saves until you confirm. Method edits
  use the exact same card. The Library's **Edit** page remains for hands-on
  fine-tuning. However you change it, it stays the SAME Routine: same chat,
  same history, and old results keep the look they were made with. Vaenyx
  numbers the versions itself. If the behaviour changed, any app keys granted
  to this Routine stop working until you re-grant them under Tokens — never
  silently. Community Routines cannot be edited in place.
  Find the full Library under **My Tools → Advanced → Routines and Methods**.
- **Where they live** — the **Library** screen, in four tabs: Routines, Tokens,
  Methods, Community. Each tab says what it is on its own first line, and each
  has the same two buttons above its list: make a new one, or find one in the
  community. The Methods tab has a third, for importing a SKILL.md.
- **Publishing** — the button is on the title row of the dialog, next to the ×.
- **Community** is where your community account lives. You only need it to
  publish — using what other people published needs no account at all.
- **Cards carry the name only** — click one and everything about it opens in
  a dialog: description, steps, tags, version, publishing. The only things
  kept on the outside are the ones that need you to do something: a new
  version, corrections waiting, examples whose answers changed. Close the
  dialog with the ×, or with the back button on a phone.
- **Edit a recipe** — Library → the Method → **Edit recipe**.
- **Corrections waiting for you** — when an app sends back a corrected answer,
  it waits inside that Method until you look at it. The **Methods** tab carries
  the number, and the card says how many. Keeping one turns it into an example
  and takes it off the list for good.
- **After updating a community Method, check it against your own examples.**
  The dialog offers it the moment the update lands. It re-runs up to six of the
  examples you accumulated and compares the answers — the author could not have
  checked this for you, because they tested against their cases and not yours.
  If an answer moved, the card shows a red mark and the previous version is one
  button away. Each example is one real model call, so it only runs when you
  press the button.
- **Editing a Method that came from the community makes your own copy.** Theirs
  is never changed: it stays installed, and it keeps receiving its author's
  updates. Your copy is named by you, credits the original author permanently,
  and from then on its corrections stay on this computer instead of going back
  to that author — they describe your steps, not theirs.
- **Test run** — the same screen. It runs for real but changes nothing. If the
  Method reached for something it did not get, the result says so above the
  output and names which of the three layers said no.
- **Tags** — rename and group them from the Library screen.
- **Import / export** — Library → **Import Skill** takes a SKILL.md folder;
  each Method can be exported the same way.
- **Let another app use one** — Library → **Token**. A Token is an app key: one
  of your other apps holds it and can then call the Routine or the Methods you
  granted it, and nothing else.
- **What a key may do** — the key's card, **What It May Do**. The same eight
  capabilities as AI Settings, in the same order, with a tick each. A new key
  starts with **nothing** ticked — it may run the recipe you granted it and no
  more — and the card says what it may do without opening anything.
  - **Fetching can never be given to a key.** The row says so rather than
    quietly disappearing. Reaching into your own files on another program's
    behalf is not something a key carries, whatever it asks for.
  - **Web takes its own approval** — a separate press, not the same tick as the
    rest, because a key that can reach the internet can make this machine
    somebody else's way onto it. You can take it back with the switch.
  - **The ceiling still wins.** A capability switched off in AI Settings shows
    as _off for the whole machine_ and cannot be ticked here at all. One you
    granted before it was switched off stays on the key, does nothing while the
    machine says no, and works again the moment you switch it back on.
  - **Only from User Mode**, like the other two layers.
  - **What the app is told** — if a Method asks for something the key was not
    given, the run still happens without it and the answer names the capability
    and says which of the three said no. It is never silently dropped, so a
    refusal cannot be mistaken for a poor answer.
- **Keys you already made** — every key made before this existed has nothing
  ticked, so nothing gained reach on its own. Tick what each app actually needs.

## 7. Community

- **Browse what others made** — the **Community** screen.
- **Install** — choose **Install**, review the item, then confirm. The review
  names the Method or Routine, its creator and source, and the exact version
  that will be installed. If the package changes after that review, Vaenyx
  stops and asks you to reopen it instead of installing a different version.
- **Check capabilities before you install or update.** The same review lists
  every capability the item requests. **Ready** means this Vaenyx can provide
  it, **Off in Settings** means you switched it off, and **Unsupported** means
  this build cannot provide it. An update marks capabilities it requests for
  the first time. Installing does not switch anything on, loosen the current
  Mode, or add a missing model connection.
- **Community items do not bring executable Tools or code.** They are
  declarative recipes and orchestration. They can only ask for Tools built or
  reviewed into Vaenyx, and the existing global, Mode and runtime limits still
  decide what happens. **No Capabilities requested** only describes that
  capability list; the ordinary text or other input you supply to the recipe
  is still used when it runs.
- **Publish your own** — the Publish button on one of your items. Needs a Google
  or GitHub sign-in, because your name goes on it.
- **If it needs something Vaenyx cannot do yet** — publishing is refused, and the
  Method stays here and keeps working for you. A Method that cannot run on this
  computer cannot run on anybody else's either. Vaenyx then **asks** whether it
  may write down that the missing thing was wanted. What gets written down is
  the name of the capability and a count — nothing about the Method, nothing
  about its recipe, nothing else from this computer — and it stays on this
  machine; when an update finally brings that capability, Vaenyx knows it was
  waiting and tells you. Saying no writes nothing and changes nothing else.
- **Pause publishing** — Settings → Sharing. Nothing of yours leaves while it is
  paused.
- **Corrections you make can become shared examples** — always stripped of
  personal detail first, and you can withdraw one afterwards (Settings →
  Sharing → the flywheel list).
- **See exactly what would be sent** — open **See exactly what would be sent**
  on any waiting item. That is the actual text that leaves, not a summary of
  it, plus what the stripper masked. The stripper is not perfect, which is why
  the 48-hour wait exists and why this is worth opening.
- **Anything touching health, family or money never goes on its own.** It is
  held and shown to you, and you allow that one item after reading it. There is
  no setting that answers this in advance, on purpose — each one is its own
  decision. Allowing one does not send it early: it still waits out the window
  and you can still pull it back.

## 8. Tasks and schedules

- **One-off task** — ask for something to be done and Vaenyx files it as a task.
- **Activity** shows tasks for the current Mode. Questions come first, then interrupted
  or failed runs, active work and recent results. Open a card to answer or review it.
  Archived conversations stay out of this list.
- **Activity → Goals** keeps a checklist in this Mode. Add a date or link a task,
  tick each completed step and archive the finished goal. Linking opens the task
  on demand. Dates alone do not start work. Set a separate reminder time.
  Choose explicit reminders, daily due-goal summaries from 9 am, or pause.
  Quiet hours use the computer clock. Reminders require notifications and a
  running host. A scheduled notification is not proof of delivery.
- **Resume With Unverified Leads** runs the task again using available Codex
  search leads after interruption. It uses model allowance. Review History
  for partial results. **Notify Only on Changes** skips a repeat notification
  when consecutive successful results match after normalizing whitespace.
  History stays visible. Failures and questions still need attention.
- **Routine Spaces** shows results from a linked Routine conversation in this
  Mode. Preview the latest result, a gallery or a journal. Suggestions use
  result counts and validation failures. Save or dismiss them yourself.
- **App Actions** on the host in User Mode lists actions offered by connected
  apps. Only send plain text to a trusted app. Check the app, declared read or
  write access and exact text before each approval. A pending request can be
  cancelled. After pickup, check the app if the outcome is unknown. Never
  repeat a write on the assumption that it failed. History here is temporary.
- A task waiting for your answer keeps its question. Scheduled runs wait until you reply.
- **Scheduled** filters Activity to repeating tasks. Pause keeps the original timing.
  Set or remove the schedule inside the task.
- **Research progress** counts Codex search events. A search does not prove a page was read.
  A search event or new answer text renews the three-minute idle window for Codex research
  tasks, up to ten minutes per turn. Retry starts a new attempt.
- **Restart** from Settings waits for you to try again when tasks are running.
  A staged update stays ready. A saved question does not prevent restart.
- **Paused Schedules stay visible.** Their saved timing is shown with one
  **Resume** button; restoring an archived Conversation never presses it for
  you.
- **See what ran** — open the task for its run history and results.
- **Cancel or retry** — buttons on the run itself.
- **Follow long work without keeping the screen open** — the task Conversation
  has one progress card. It shows queued, running, waiting for you, completed,
  failed, cancelled, or interrupted, plus the current and completed steps. The
  same card survives a refresh, restart, or another signed-in device; older
  delayed updates cannot move it backwards. Failed or interrupted work offers
  **Retry**, and completed work can jump to its saved result. The card contains
  short status text only, never private model reasoning or raw logs.
- **Waiting for you** — shown only while the run has asked you a question you
  have not answered or skipped yet. **Answer the question** jumps to it; your
  answer or Skip lets the run continue. Pending Inbox items never set it, and a
  restart keeps the run waiting until you answer.
- **Talk to a task** — the box at the bottom of a task takes everything the chat
  box takes: a photo, a PDF, something spoken. It is the same conversation
  underneath, so every task already has this, however long ago you made it.
- **A repeating task does not repeat itself.** Each run is shown what its last
  five runs already gave you, with one order: do not deliver it again. If
  something there has changed, it leads with what changed; otherwise it goes
  looking for ground the earlier runs missed — other sources, other corners of
  the subject. On a genuinely quiet day it says so in a line rather than
  padding with what you have already read. Anything you asked for in the
  task's own chat (format, length, what to leave out) still carries into every
  run; it is only the content that has to be new.
- **Prerequisite** — the computer must be awake at that time. If it was not, the
  run is marked failed with the reason; nothing is silently retried on a
  different model.

## 9. AI Settings — capabilities and models

- **Try the installed local voice** — under **Speaking**, click **Preview
  Local Voice** to listen without changing your assignment. **Use Local Voice
  Only** then assigns offline speech and clears the Speaking backup. It has
  no per-use charge.

- **Connection** opens first in **Settings → AI Settings**. It has three groups. Open **1 · Subscription → Account** for ChatGPT or Claude. Under **2 · API**, choose **Add API Provider** or **Manage Key**. Under **3 · Local Model**, connect a local server or download a voice. Adding or removing connections does not assign models.
- **Assign** shows each task in its own card, starting with **Main**. Each task shows its assignments. Press **Change** or **Choose** beside **Primary** or **Secondary**. Pick Subscription, API or Local Models, then the provider and model. **Test & Save** runs that choice alone. Cancellation and failed tests leave your saved selection in place. To remove a secondary, select **Change → Clear**.
- **Main** handles chat, routines, methods, memory, summaries and drawing prompts. Model research follows Web Search. Research handles unscheduled runs. Different existing models, backups or levels stay under **Saved Exceptions**. Once both sides match, later changes apply together.
- Scheduled tasks use the current **Main** models and levels on each run, including previously scheduled tasks. The timing and instructions stay the same. Subscription tests for Web Search and Research run a live search and check the UTC date and source. Use **Test Only** in Web Search to try a choice without saving. A text reply alone does not verify search.
- **Document Reading** sends the PDF or extracted text to the selected model. Use **Settings → File Access** to choose folders or add a path.
- For supported subscription models, choose the model and reasoning level together in the same menu, for example **Model A · Low**. Auto uses the task’s usual level. Regular chat uses Medium unless the conversation sets a level. Quick tasks can use Low. Primary and Secondary have independent levels and can use different levels on the same model. **Find New Models** refreshes the levels. A level set in a conversation takes priority for that conversation.
- In **Assign**, choose **Change** on a model, then pick a supported provider. Subscription candidates appear automatically in the same menu, marked **New**. Numbered versions appear newest first with each model’s levels together. Aliases stay available. **Find New Models** refreshes the list. Your provider, current selection and saved assignment stay in place. If the lookup fails, the previous list stays available.
- **App Relay** — Press **Generate And Copy Code**. Paste it into your app and choose **Connect Vaenyx**.
- **Test** uses just the selected side, including for voice input and output.
  A failed test does not call the other side. Windows OCR, Qwen3-VL and local
  Stable Diffusion clear old backups when first selected. To let a remote secondary receive content on failure, explicitly approve it when adding it.
- **Advanced Tools → Connection Diagnostics → Explore Free Options** lists possible providers. For the Text model
  quick test and the Forge check, open **Advanced Tools → Connection Diagnostics**.
- **GPT ↔ Claude Auto Backup** under **Assign → Main** lets text jobs and scheduled news send the task, context and compatible attachments to the other selected subscription after confirmation. Each job uses its tested secondary and effort. Schedules use Main. Turning this off still permits backups within the same subscription or local connection.
- Vaenyx tries once after a definite startup failure, rate limit or overload rejection. It stops on partial output, reasoning, search activity, timeout, cancellation, denied access or unknown results. Chat and scheduled results identify the substitute model. Pinned chats, local-only modes, metered APIs and third-party apps do not switch subscriptions. **App Relay → App Default** controls pairing and Follow Vaenyx separately.
- Each task keeps its own settings. An unavailable model fails by name. A per-call test uses only the named choice.
- **A refused model is named** — the error identifies the requested model and the model Codex refused, with directions to AI Settings. Retrying does not silently select a different model.
- **Add a new model** — open **AI Settings → Assign → Main → Change**, select the provider, click **Find New Models**, select a candidate, then click **Test And Add**. Only a successful test adds it to the available models. Use **Test & Save** separately to assign it to the task. If the catalogue is behind, use **Enter Model ID** with the provider’s exact ID. No work is reassigned when you add a model.
- **Archive a model** — select an added model and click **Archive**. Its record stays under **Archived**, where **Test And Restore** makes it selectable again if it still works. Change any Vaenyx assignment that still uses the model before archiving. A personal app's existing assignment is left in place.
- **Update Codex** — updates Vaenyx’s own Codex component to Codex 0.173.0 for this build, then refreshes the model picker. It keeps the login and selected model. Use this when an old component lists retired models or cannot use a new model. An update does not grant model access; Test still verifies your account.
- **Update Claude** — installs the checked Claude subscription component alongside the original and refreshes the model list. Choose a versioned ID such as `claude-sonnet-5-6` to test it before adding. Existing Claude aliases keep using their original component. The Anthropic API Key connection is separate.
- **App provider access** — open **Settings → AI Settings → App Relay**, select **Usage** beside a personal app and choose **Manage Providers**. Approve a configured API connection or a loopback local model for this App. API usage may be billed to that Key. The App still uses its existing connection and shows the updated catalogue when its model picker opens. Each job needs its own model test before assignment. Revoking a provider blocks it for this App. An API Key or local address change requires a fresh approval.
- **Reconnect ChatGPT** — available even when Codex says Connected. Use it on the computer running Vaenyx; the button waits for this sign-in to finish, then new calls use the refreshed connection. It keeps your selected model.
- **Test results belong to a selection** — changing the provider or model hides results for the old selection. Test is disabled while its choice is being saved.
- **Independent choices** — the upgrade keeps the previous effective choices. Changing Main does not change the other eight cards or connected apps. The conversation switcher applies to that conversation. Select the subscription for connected apps under **App Relay**.
- **Free or paid, marked per job** — every provider carries a badge, and the
  engine lists mark the job that costs money even when the provider is
  otherwise free. Gemini is the one to know: its free tier covers text,
  pictures-in, hearing, PDFs and speaking, and gives nothing for **making**
  pictures — so its entry on the Drawing row says so.
- **What each row would affect** — a capability row says how many Methods
  declared it ("3 Methods use this"), so you can see who would notice before
  you switch it off.
- **Two engines can speak, plus the one on this machine** — Gemini (English and
  Chinese) and Cloudflare Workers AI (**English only** — given Chinese it says
  so rather than mispronouncing it). The voice installed on this machine speaks
  both, costs nothing per use and never leaves the computer.
  - **Gemini's free tier allows three spoken replies a minute** (measured
    against the API, 2026-08-07). A fourth is refused for a few seconds, and
    Vaenyx says how long to wait rather than pretending the day's allowance is
    gone. The voice on this machine has no limit at all.
- **Free models** — the **Free models** button beside the heading shows what was
  found last time; **Ask again** beside it uses the Model Research selection again and then
  shows you the new answer. **Careful:** The answer says which model said it and
  when, because free tiers change constantly and models state them wrongly with
  confidence. Check the provider's own site before relying on it.
- **Two groups, never mixed**
  - _Use a subscription you already have_ — ChatGPT (Codex CLI) and Claude.
    They lead the Connection card, OpenAI first and Anthropic second, connected or
    not — each with its sign-in right on the card. Sign in once, inside the
    app. These are **not** free credit; they are your own paid subscriptions. Both need a component that is **not** included in the
    download, so the first time you press either sign-in button it fetches one
    first — a minute or so for ChatGPT, about 250 MB for Claude. The installer
    also offers both as a tick, which fetches them during setup instead of
    making you wait at first use; either way, everyone who uses neither
    downloads neither. If the fetch fails
    it says so and retries on the next press; nothing else in Vaenyx is
    affected.
  - _Free API allowance_ — pick a provider and paste its key.
- **The Assign table is the whole picture** — one row per capability, and
  the row carries both halves: which model does that job, and whether Vaenyx may
  do it at all. Hearing, Speaking, Vision and Drawing each choose their own
  model; Reading and Web have separate choices. Manage folders separately in Settings → File Access.
  - **Hearing** _(Voice in)_ — speech to text.
  - **Speaking** _(Voice out)_ — text to speech.
  - **Vision** _(Picture in)_ — looking at a photo.
  - **Drawing** _(Picture out)_ — making a picture.
  - **Reading** _(Documents, PDF)_ — a document you attached.
  - **Local recognition** — In AI Settings, test Windows OCR before selecting it. Scanned PDFs support up to 20 pages and blank pages raise an error. For Vision, download Qwen3-VL (about 3 GB), test it, then select it. Each local choice clears that row's backup. Chat may still receive the extracted text and descriptions. Check dates and amounts against the original.
  - **Drawing** — Download Stable Diffusion 1.5 with LCM (about 4.4 GB), check the sample and select it for local drawing. It draws one 512×512 picture at a time. Chat can still use the Drawing Prompts model to prepare prompts. For cloud drawing, check the account suffix and Workers Free plan in Cloudflare before testing FLUX.2 Klein. Free stops at the quota. Paid plans can bill overages.
  - **OCR** _(Text in pictures)_ — turns the words in a scan or a photo into
    text, on a dedicated OCR engine (Windows OCR or Mistral OCR), never the main model — a
    chat model that cannot make out a character invents a plausible one, and
    numbers on a quote turn into money. Reading a scanned PDF is OCR plus
    Reading together, which is why they are separate switches: with only OCR
    on, a scan becomes text for your own eyes and no model sees it. Dropping a
    scan in with OCR off gets a plain sentence and a turn-it-on button, not a
    silent empty answer. Photos work the same way: when OCR is on, the exact
    words in a photo you attach are machine-read by the same engine and handed
    to the model alongside the picture, so a photo of a page and a scan of the
    same page read identically — Windows OCR runs locally and Mistral may charge per page.
  - **Fetching** _(Files on this machine)_ — opening text files from folders you
    name yourself under Settings → File Access. Text files only, and not large ones.
    Vaenyx opens the file itself, so it works with whichever chat model you
    use — the model is handed words and never gets a tool that could reach a
    disk. A PDF still goes
    through the document button in a chat, which is Reading. A Method or a
    Routine cannot use this at all yet.
  - **Web** _(Web pages)_ — going out to the internet.
- **The switch is a ceiling** — anything switched off on a row is out of reach
  of every Method, every mode and every app key, whatever they ask for. Web is
  the one that is not all the way there yet: switching it off stops Methods and
  app keys from searching, but an ordinary chat still looks things up, and the
  card says so on its face.
- **A mode can be narrower than this, never wider** — each Custom Mode has its
  own eight switches under Settings → Modes → **What It May Do**, and they can
  only take away. See _Modes_ below.
- **An app key is narrower still** — every key another app holds has its own
  eight ticks, under Library → Token → **What It May Do**, and starts with none
  of them ticked. Fetching can never be ticked there at all. See _Methods and
  Routines_ above.
- **What is on when you install it** — everything Vaenyx already does on this
  computer: Hearing, Speaking, Vision, Drawing, Reading. **Web is also on**: a
  model that cannot look anything up answers today's question out of last year's
  memory and sounds just as certain, and being confidently wrong is worse than
  reaching the internet. **Fetching is the one that starts off** and stays off
  until you decide otherwise — that is Vaenyx opening your own folders.
- **Two of them explain themselves before you use them** — once each, and both
  buttons in the window are real, so _Switch it off_ really switches it off.
  - **Web** — the words your model searches for leave this machine. They go out
    through that model's own backend, and a search company on the far end
    receives them; Vaenyx does not choose that company and never contacts it
    itself. The model writes those words, so they can say things you did not
    type. Because Web ships on, this is shown the first time you open the card
    rather than waiting for a switch you may never touch.
  - **Fetching** — the part people miss is not that Vaenyx can read a file. It is
    that **the words in that file are handed to whichever model is answering**,
    exactly like anything you type into a chat; if that model is a cloud one,
    they leave this machine. Vaenyx opens the file, never the model, it reads
    nothing until you name a folder, and no app key can ever be given this.
- **What one call costs** — at the bottom of **Assign**. Vaenyx charges
  nothing and never will; what gets spent is your own model connection. A
  **subscription you already pay for** (ChatGPT via Codex CLI, Claude) costs
  nothing extra per call — you are using the allowance you already bought, and it
  runs out rather than billing you. A **metered API key** (OpenAI, Anthropic,
  Gemini, Groq and the rest) bills you per call, by how much went through it, and
  looking at a photo and reading a document cost the most, because pictures are
  dearer than words and a document is read as pictures too. **Nothing at all**
  for the voice on this machine and for any local model, because those run here.
  Opening a file is free too — but the words inside it are then handed to
  whichever model answers, so the file is free and the answer costs whatever
  that model costs. No prices are printed: they are the provider's,
  they change, and a stale number of ours would be worse than none.
- **Every row is the same shape** — the drawing, the name, which model does it,
  a **Test**, an arrow for that row's own settings, and the switch.
- **Test a row** — every row has a **Test** button that really does that one
  job once, against something whose answer is already known, and says which of
  three things happened: it worked, it failed in the failing side's own words,
  or that path is not built. Hearing and Speaking are tested by this device
  rather than by the server, because nothing on the server can listen or speak:
  Hearing records three seconds from your microphone and shows what came back,
  Speaking says one line out loud. Hold the button to see what one press costs,
  because some of them spend real money.
- **When the backup voice speaks, you are told** — Gemini's free tier allows
  three spoken replies a minute; when it refuses, the Speaking row's backup
  reads the reply and a notice names which voice stood in and why. A voice
  that changes without a word was a bug, fixed 2026-09-06.
- **A connected model that cannot do a job is greyed out, not hidden** — so you
  can see it is there and that it is not the tool for this.
- **If an engine stops working** — Vaenyx does not quietly switch to another
  model. It tells you which one failed and why, and you change it here. That is
  deliberate: a silent swap means never knowing who wrote the answer.
- **If your backend cannot do the thing you asked** — one sentence, the same
  everywhere it happens: _Vaenyx cannot do X with Y_. It names the backend, it
  names what could not be done, and **when something else did the job instead it
  names that too, and what it cost you**. Two of those happen every day: a model
  that cannot open a PDF is handed words this machine pulled out of the file, so
  drawings, tables and layout never reach it; a model that cannot see a photo is
  handed another model's description of it. Both are useful, and neither is the
  real thing — so neither is allowed to pass as it.
- **An account is connected in one place** — the **Connection** tab, and nowhere
  else. A key belongs to the model, not to the job you bought it for, so it
  joins one shared pool: connect a provider once and every row that provider
  can serve may choose it. A capability row only ever chooses.
- **Cloudflare Workers AI (free pictures)** — pick **Workers AI (Cloudflare)**
  from **Connection → 2 · API → Add API Provider**. It asks for two things, because a
  token made from Cloudflare's Workers AI template cannot say which account it
  belongs to: the **token** (Cloudflare dashboard → My Profile → API Tokens →
  Create Token → Workers AI template) and the **Account ID**, which is in the
  address bar once you are signed in — `dash.cloudflare.com/<that long code>`.
  Vaenyx checks the pair with a real call before saving it, so a wrong one says
  so while you are still looking at the field. The same connection can also
  answer chats. Connecting it does **not** change which model draws: that stays
  whatever the Drawing row says, even if that row is empty. Once it is
  connected you can re-save either field on its own — correcting an Account ID
  does not mean fetching the token again.
- **A voice on this machine (free, offline)** — the bottom of the **Connection**
  card, **Download Local Voice**. It is about 150 MB, once, and it puts a
  neural voice on this computer: no key, no per-use cost, works with no
  internet. Chinese and English voices are both included. Watch the progress
  bar there. Select it separately in Assign under Voice Output. The same
  block removes the download again, and asks you once before it does. Which of
  the voices reads a reply is chosen on the **Speaking** row instead — that is
  how the job sounds, not what is installed. There are more voices than the two
  that come with it, and **picking one you do not have yet starts its own ~60 MB
  download**: the option says so, and the progress shows on the Speaking row
  where you started it.

- **What each provider does with your content** — every model card, and the
  engine lists, carry the provider's own terms beside the choice: whether it
  trains on what you send, for how long it keeps it, and a dated link to the
  source. Copied from their terms, never our judgment — the call stays yours.
  The one worth knowing cold: the two easiest free options (Gemini's free
  tier, Mistral's free tier) **both train on what you send them by default**.

- **Find New Models → Test And Add** — the account supplies the model list. Testing sends one short sample to the model you select and shows the response, time and model evidence. Added models appear in the Assign rows and the chat model picker. Archive an unused model to hide it from new choices; select its **Archived** entry in the same menu and use **Test And Restore** to bring it back. Claude reports its model on
  every answer; Codex echoes the model the thread was set to and refuses one
  your plan does not allow; a key backend reports nothing, so its test shows
  the model as requested. The **Main model quick test** under **Advanced Tools → Connection Diagnostics**
  still sends one line through the Text model exactly as chosen on screen.

## 10. Subscription Door — lending your subscriptions to your own apps

- **Review One Request on this computer** — a supported HTTPS app can open
  a local Vaenyx window. Sign in as Owner in User Mode. Check the site's
  exact address, review the text and select its matching Codex profile.
  Approve once to send that text to Codex and return the answer to that
  site. Cancel to decline. This uses your subscription and expires after
  three minutes. It needs no Tailscale and grants no ongoing access.
  Remote App Relay access still requires your private network.

- **Local sessions** — check the HTTPS site, App profile and requested limits before approving. A session lasts up to 45 minutes while both windows are open. A timed session has no call count limit. A counted session allows up to 32 text requests. Stop prevents further calls. An active call may still finish. Each call uses your personal Codex without files, tools or paid fallback. No reusable key is shared.

- **What it is** — Settings → AI Settings → **App Relay**. Your other
  apps borrow your ChatGPT and Claude subscriptions through this computer.
- **Why it exists** — those subscriptions can only be used by a machine running
  their command-line tools. Websites and cloud servers cannot.
- **Switch it on** — the toggle. It starts closed.
- **Who gets in** — Each connected website has a separate credential bound to the app account and your Tailscale identity. Library tokens cannot be used for pairing.
- **Files** — apps send a short-lived download link, never the file. Vaenyx
  fetches it only from the hosts you listed, uses it, and deletes it. Claude
  reads a PDF directly. For OpenAI, Vaenyx privately turns up to 20 PDF pages
  into temporary pictures and sends those to Codex; no API key, paid API or
  outside converter is used.
- **Research for your apps** — apps can explicitly request bounded search,
  webpage/file reading and analysis through the existing Relay. Each app keeps
  its own memory, rules and saved results; Vaenyx uses only that request's data.
  Results include source/page evidence, missing information, conflicts and a
  stopping reason. Partial research is not a finished business report. Long PDFs
  can be read by page ranges; static webpage reading cannot expand interactive
  content. No paid OCR or automatic model substitution is enabled.
- **Temporary local PDF approval** — an operator can install an exact file list
  outside the repository. In `/?local-files=1`, the Owner selects eligible files
  for the preassigned App, website and task. There is no path input or folder scan.
  Each reference lasts ten minutes and permits only its approved pages. Revocation,
  key rotation, disabling the App or restarting Vaenyx invalidates it. The App uses
  [the local-file protocol](relay-local-files.md) with the existing research call;
  cloud download links continue to work unchanged. Repeating the identical completed
  request within its lifetime returns the saved in-memory response, without another
  model call. Running, failed or changed attempts cannot be silently resubmitted.
- **Reading and citation recovery** — an initial bounded read can discover the
  actual text length without guessing a range. Exact out-of-range requests return
  the available length and retain the failed operation. A rejected answer gets
  at most one evidence correction within the same time and tool limits; invalid
  citations remain rejected, while successful source reads stay in the record.
  This includes wrongly labelling new findings as caller-provided or historical
  material: those labels require matching evidence actually supplied by the app.
- **Task completion and source coverage** — a task can finish when its requested
  fields and necessary evidence are satisfied, even if unused search candidates
  or other document ranges remain unread. Source coverage and unread ranges stay
  visible; completion never relabels them as read. Missing task requirements,
  unresolved conflicts and invalid citations still prevent completion. If the
  task requires a full review or cross-check, that scope must actually be done.
  Vaenyx validates structured evidence; it cannot independently prove that every
  natural-language requirement has been interpreted correctly.
- **Research limits** — the action budget counts Vaenyx's dispatched search/read
  actions, not hidden provider sub-actions or fees. Unknown usage stays unknown;
  unenforceable token/cost caps are refused. Apps use `null` for unset token/cost
  caps; the interface preserves it rather than turning it into a zero-cost cap.
  After an uncertain timeout the app
  must not blindly resend. Live research quality and cloud connectivity require
  separate verification; an offline test is not proof of either.
- **What is written down** — time, kind of job, which subscription, how long,
  worked or not. **Never** the prompt, the file, or the answer.
- Choose **Usage** next to an app to see its monthly calls by engine and its latest results. Select **Failed** for the reported reason. The month uses UTC. Times are local. Up to 20 entries for this connection are shown from the last 50 calls across all apps. Reconnecting creates a separate connection.
- Below **Connected Apps**, **This Month** includes Vaenyx and removed connections. **File Sources** lists the domains allowed for file downloads. **Limits** sets file count, file sizes, timeout and call rate for all apps. Disconnecting an app revokes access and leaves usage totals intact.
- **Connect another app** — Sign in to your personal subscription, select it under App Relay and enable App Relay. Both computers need access to the same Tailscale network under your identity. The phone companion QR code is separate.
- Click **Generate And Copy Code**. No app selection is needed. Only paste into a trusted app. The first successful redemption grants the signed-in account access to your App Relay subscription and binds the website. A new code replaces the previous unused code.
- Paste the code into the app and press **Connect Vaenyx**. There is no approval redirect. The code works once within five minutes. A different browser or account needs its own code. If the connection fails, check Tailscale and browser local-network permission before retrying.
- **Connected Apps** marks previous connections with a hollow dot. Refresh Apps shows progress and confirms when the list is up to date. Choose Rename, edit the label in place and press Save or Enter. Cancel or Esc discards edits. Clear a custom label and save to restore the original name. This only changes the display name in Vaenyx. Disconnect revokes the corresponding grant. After a new connection has successfully run a task, the local Owner can retire all previous connections together. Other devices must pair again.
- The app follows the approved App Relay subscription by default. Open the app’s model picker to see newly available models. Test a model for a job before assigning it. Extra API and local provider access needs separate approval.

- **Prerequisite** — the app's device must be on your private network, and now
  the door itself checks: a request from outside the tailnet is refused with a
  clear answer (RELAY_TAILNET_REQUIRED), **even with a correct key**. A leaked
  key alone can no longer reach your subscriptions from the internet. The
  Vaenyx web page itself is not affected — a phone browser without Tailscale
  still opens it.

## 11. Using it away from the computer

- **Mobile companion** — Scan the Phone Access QR and check the computer address.
  Tap **Connect**. The app recognises Full or Lite automatically. Tap the top-left computer name to see saved computers. Choose another computer to switch directly, or tap the current computer to close the menu. **Add Computer** scans either the Vaenyx App or Browser code. Each computer has its own sign-in and conversations. Finish drafts before switching. Only one workspace opens at a time. If the selected computer is offline, the app waits for your choice. Your last confirmed computer reopens on launch. Switching clears the temporary Lite session. To end
  your Full session, use **Sign Out**
  in the workspace before forgetting the computer.
  For Lite use **Connect My Phone** on your computer with your own HTTPS-enabled
  Tailscale account on both devices. Scan the address, select an operation,
  match the request number, test and approve in Lite. Check approval on your
  phone within one minute. Only a local text model or your own supported API
  key can serve this connection. Leaving the phone app clears the session.
  Turn off phone access in Lite to revoke grants and stop its phone listener.
- **Returning to Vaenyx** — After the first connection, the phone opens the saved computer directly. An expired session opens the computer's sign-in screen. Tap the computer name at the top of chat, Forge or sign-in, or swipe down on the name. Choose another saved computer. The phone app checks the selected address before opening it. If the computer is unreachable, retry or open the connection settings to change it.
- **Vaenyx App** — scan the App code with your phone camera, open the updated app, compare the full address and tap **Connect**. Existing computers stay saved. Sign in separately on each computer. The system camera opens a **Browser** code as a website. If the camera does not support app links, use **Add Computer** in Vaenyx to scan the Browser code. Approval codes cannot add computers.
- **Computer Name** — On each computer in User Mode, click the top-left computer name → **Rename** → **Save**. Or edit **Computer Name** at the top of **Settings → User Settings → Phone Access**. Sign in on the updated phone app and open the top-left menu. When you switch, the phone remembers the last name for offline use. Other entries refresh when you next open their workspace and menu. The address, sign-in and Windows computer name stay the same.
- **Web browser** — Open the computer menu and choose **Add Computer**. Save the other computer’s HTTPS address from Phone Access. Check the displayed host before signing in. Shortcuts are local to each browser and site. Add the return shortcut separately. Other computers are checked when opened. In User Mode, **Rename** changes the current computer name across signed-in devices. Editing or removing a shortcut only changes this browser.
- **Phone privacy and account deletion** — Open **Privacy Policy** or
  **Request Account Deletion** below the pairing controls. Both links work
  before pairing. In the Core workspace, the Community tab also links to
  account deletion when you are signed in to publish.
- **Report an AI response** — Open **⋯** on the reply and choose **Report Reply**.
  Choose a reason, check any text you typed, and send. A receipt confirms
  when the operator has received it.
- **Phone updates** — Tap the version for **Check for Updates**. On Android
  the app can download an available Play update while you work. When it is
  ready, choose **Install And Restart**. On iPhone an available App Store
  update opens the App Store. TestFlight manages beta notifications and
  automatic updates. **Later** hides the same prompt for up to one day.
- **The guided way** — Settings → **Phone Access** (the end of the first run
  offers the same step). Three lights — _Tailscale installed_, _Signed in_,
  _Phone channel on_ — each with a button that fixes it: Vaenyx installs the
  free Tailscale client, opens its sign-in page, and turns the channel on.
  When all three are green, a QR code appears.
- **The QR code waits for the public side** — before showing it, Vaenyx asks
  public DNS itself whether the address really exists out on the internet.
  While it does not yet, the page says so and keeps rechecking. If Tailscale
  wants its one-time approval first (a tailnet-wide setting called Funnel),
  Vaenyx shows an **Approve It On Tailscale** button — one click on that page,
  once ever, and the recheck turns green by itself.
- **Scan the code** — with the phone's camera, then open the link. The QR code
  is drawn on your own machine by Vaenyx itself; the address is never sent to
  any outside QR or link service.
- **The address is public, your Vaenyx is not** — the channel gives this
  machine an https address anyone could type, but everything behind it asks
  for your Vaenyx password first. The phone needs no Tailscale app for this.
- **Log in on the phone** — with your own Vaenyx account, same as at the
  computer.
- **Add it to the home screen** — iPhone: Safari → Share → _Add to Home
  Screen_. Android: Chrome → top-right menu → _Install app_ (or _Add to Home
  screen_). It then behaves like an app.
- **If the phone cannot open it** — a freshly opened channel can take a minute
  or two to become reachable from the internet. The Phone Access page keeps
  rechecking and shows the QR code once the address is confirmed live; if the
  page could not reach public DNS to check, wait a minute and scan again —
  then only the phone can prove it.
- **If a device that worked suddenly cannot open it** — the waiting page on
  that device diagnoses itself. When it says a public DNS service is
  answering wrongly, it offers a one-tap "ask them to clear it" first
  (Cloudflare's own purge tool; Google's equivalent is a link) — worth one
  try, though it does not always take. The **reliable** fix is the steps
  under it: point that device at the healthy resolver the page names; the
  waiting page then reloads by itself. Vaenyx also watches its own address:
  one public resolver going wrong shows only as a line under the QR code on
  the Phone Access card (it recurs and heals itself); both going wrong at
  once — nobody can reach the app — earns a note in the main conversation and
  a push.
- **Notifications** — Settings → Notifications → allow, then **Test** to prove
  one arrives.
- **Several results fold into one** — a notification arriving while another is
  still showing becomes a single _Vaenyx (n)_ entry with one item per line.
  Expand it to read them; tapping it opens Vaenyx. Dismiss it and the next
  result starts a fresh, full notification again.
- **No banner while you are looking at it** — a device with Vaenyx open on
  screen shows no notification at all; the result is already in front of you.
  Devices where it is closed or backgrounded still get one.
- **The console route** — `Vaenyx-Connect-Tailscale.cmd` in the Vaenyx folder
  drives the same Tailscale commands by hand. It uses the client installed
  under Program Files.

## 12. Backup and restore

- **Back up now** — Settings → Backup → **Create backup**.
- **Automatic backups** — the same screen: off, daily, or weekly, and the hour.
- **Encrypt them** — set a backup password. **Warning:** Lose that password and
  the backup cannot be opened by anyone, including you.
- **Where they go** — the destination on that screen; how many are kept is the
  _Keep_ setting.
- **Restore** — Settings → Backup → the backup → **Restore**.
  **Warning: restoring replaces everything you have now. It cannot be undone.**
- **Note** — pushing to GitHub is not a backup, and deploying is not a backup.

## 13. Modes

- **What a mode is** — a restricted way in, for a shared or borrowed device.
- **Make one** — Settings → Modes → **New mode**. Give it a PIN.
- **What it locks** — settings, the chats outside that mode, and — if you say so
  — what Vaenyx may do at all while somebody is inside it.
- **What this mode may do** — on the mode's card, **What It May Do**. The same
  eight capabilities as AI Settings, in the same order, with a switch each.
  Switch off what a borrowed device has no business doing: a mode that may not
  draw, may not look at photos, and may never open your files.
  - **Web is the one to be careful with.** It carries exactly the same gap it
    has in AI Settings: switching Web off for a mode stops Methods and app keys
    from searching, but an ordinary chat inside that mode still looks things up.
    Do not hand a device over believing that switch cuts it off from the
    internet. "Local model only", in the same mode's settings, does.
  - **A mode only ever narrows.** It cannot be given something the instance has
    switched off. Those rows show **off for the whole machine** instead of a
    switch, because a switch there would be a switch that does nothing.
  - **It stays narrow.** Turning a capability back on for the whole machine does
    _not_ hand it back to a mode you narrowed — the mode's row shows a switch
    again, still off, and you decide.
  - **Only from User Mode.** From inside a mode you can neither change this list
    nor read it, whether or not "Lock settings" is ticked. That is the point: a
    mode nobody can widen from the inside.
  - **What it looks like from inside** — the thing simply does not happen, and
    Vaenyx says the mode does not allow it. It never tells whoever is holding
    the device to go and change a setting, because they cannot.
- **A device sets its own mode** — enter a mode on the device and it reopens
  there from then on; exit it (Exit PIN, if set) and it reopens in User Mode.
  Settings → Modes → Devices only **reports**: where each device is right
  now, when it was last active, and — where the browser reports one — its
  hardware model. There is nothing to choose there. Devices with the same
  generic label are told apart by picking one up and opening Vaenyx on it:
  it rises to the top saying "active just now" — then give it a name of its
  own. A named device shows its own name under the logo, so you can tell
  from the device too.
- **Forgot a mode's PIN?** From User Mode, edit that mode's card and set a
  new Enter/Exit PIN (or tick Remove to clear it). Only User Mode can — a
  forgotten PIN never locks you out of your own machine.
- **Notifications stay in their mode.** A device only receives the pushes that
  belong to the mode it is bound to: a reply or task result inside a mode
  buzzes that mode's devices, and your own devices hear nothing of it — and
  the other way round. A device bound to no mode counts as yours (User Mode).
- **A mode has its own list of capabilities.** Switching a capability on for
  yourself (Settings → AI → Assign) never hands it to a Custom Mode: a
  new mode starts from the capabilities that ship on, and you widen a mode
  only on its own card (**What It May Do**). Switching a capability off for
  yourself still turns it off in every mode. Modes made before this change got
  their own list once, automatically; if one of them lost something it was
  receiving (for example opening your files), its card says so once, with
  **Turn It Back On For This Mode**.
- **App keys, the relay and model connections stay in User Mode.** A session
  inside any Custom Mode — locked or not — cannot list or reveal app keys,
  manage the relay, or add or remove a provider's key.
- **The mode reports to your main conversation.** The periodic summary you set
  on a mode's card (daily / weekly / monthly) arrives as one line in the
  conversation Vaenyx speaks from: how many messages and chats, and "all
  within the rules" — or the questions its rules refused, listed. A push just
  says it is there. Every report is kept: **Settings → Modes → Summary** on
  the mode's card shows them, so you never have to enter the mode to know
  what happened. Every time the rules refuse a question, a note lands in the
  main conversation too, immediately, with the question and the time.
  Anything Vaenyx needs to tell you arrives in that same conversation.
- **Leave a mode** — the badge at the top of the screen.
- **Modes you already made** — a mode you made before this existed adds no
  restriction of its own until you open **What It May Do** and switch something
  off. Nothing changed underneath you.

- **A voice of its own** — a Custom Mode can pick its own voice from the
  voices the Speaking row's engine offers (a Gemini voice, or the English
  and Chinese voices on this machine); blank keeps the same voice as User
  Mode. The engine and the model are not the mode's to change.

## 14. Appearance and language

- **Theme** — Settings → User Settings → Theme. One choice applies to daily chat, Forge and its built-in example, tools and settings on this device. Status colours and the yellow dictation corrections keep their meaning.
- **Chat text size** — the same screen.
- **Language** — Settings → Language. Switches the app immediately.
- **Your assistant's name** — Settings → Personal. The instance's own name is
  under User Settings → This Vaenyx Computer.

## 15. Privacy and legal

- **Legal documents** — Settings → Legal. The operative texts, as shipped.
- **What leaves this computer** — whatever you send to a model backend. Vaenyx
  does not claim otherwise, because the backend is your choice.
- **Your own files** — none of them, unless you switched **Fetching** on and
  named the folders yourself; then a file from one of those folders can be sent
  to the model like anything else you attach. See _Files on your computer_ above.
- **Audit trail** — the Guard screen lists what was allowed and refused.
- **Change your password** — Settings → Personal.
- **Sign every device out** — Settings → Personal → **Log out everywhere**.

---

## When something goes wrong

Vaenyx now keeps technical failures behind an owner-safe boundary. What you
see names what failed, says whether your existing data is safe, and gives the
next useful action — Retry, reconnect the model, open Settings, or check the
local log. Every such message includes a stable error code and a diagnostic
number. If the problem repeats, note those two values; the matching bounded,
redacted detail is stored only on this computer in
`userdata/logs/owner-errors.log`. Raw command output, local paths, access
tokens, terminal control codes, and stack traces are never shown in the app or
sent through its API. You do not need PowerShell to recover: use the action in
the message first.

| What you see                                           | What to do                                                                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Nothing loads at all                                   | The computer is off or asleep. Wake it.                                                                                                                |
| Phone cannot reach it, computer can                    | A freshly opened channel needs a minute — wait and retry. Still nothing: Settings → Phone Access, check the three lights.                              |
| A computer cannot open it, a phone on mobile data can  | That computer's DNS, almost always. See _When it is the network, not Vaenyx_ below.                                                                    |
| Stuck on "Starting up… this page will open by itself"  | Only true for about ten seconds. After six the page replaces that line with what is actually wrong — read it.                                          |
| The browser console says `ERR_NAME_NOT_RESOLVED`       | This device could not look the address up. It is DNS, not Vaenyx. Set this device's DNS to `8.8.8.8` — see below.                                      |
| "Not signed in" on a subscription                      | Settings → AI Settings → sign in to that one again.                                                                                                    |
| An engine fails and nothing else happens               | By design. Read which one failed, then pick another engine on that row.                                                                                |
| An error shows `VX-…` and a diagnostic number          | Follow the action in the message. If it repeats, note both values; redacted local detail is in `userdata/logs/owner-errors.log`.                       |
| Voice button does nothing                              | The Hearing row has no engine, or Hearing is switched off. Settings → AI Settings → Assign → Hearing.                                            |
| The ▶ button is missing from replies                   | Speaking is switched off. Settings → AI Settings → Assign → Speaking.                                                                            |
| "You have that switched off"                           | You did, on that capability's row. Settings → AI Settings → Assign, and turn the row back on.                                                    |
| "the mode you are in does not allow it"                | That mode was narrowed, and nothing inside it can widen it. Leave the mode (the badge at the top), then Settings → Modes → that mode → What It May Do. |
| "this app key was not given that"                      | The app knocked with its own Token. Library → Token → that key → What It May Do, and tick it.                                                          |
| "no app key can ever be given that"                    | Fetching, and no key can hold it — not a setting, a rule. Do that job from a chat instead.                                                             |
| You asked for marks and the photo has none             | The Vision row has no engine or is switched off, or the model found nothing to mark.                                                                   |
| A PDF asks about pages first                           | Over ten pages, on purpose. It is telling you the cost before spending it.                                                                             |
| Your app gets a free model instead of the subscription | The door is closed, the device is off the network, or the app has not signed in to a subscription yet.                                                 |
| A Relay capability is grey                            | Press **Test all capabilities**. Read `NOT_CONNECTED`, `NOT_PROBED`, the probe failure, or the honest not-implemented reason on that engine.          |
| A scheduled run failed overnight                       | The computer slept. The failure and its reason stay on the run.                                                                                        |
| An update banner will not go away                      | Press it, then Restart.                                                                                                                                |

## When it is the network, not Vaenyx

Vaenyx has been blamed twice for a fault somewhere else. Both times the app,
the tunnel and the models were all healthy, and both times the same page —
"Starting up…" — was the only thing anyone could see. Here is how to tell them
apart in under a minute, and what each one was.

**First, prove where the fault is.** On the computer Vaenyx runs on, open
`http://127.0.0.1:3000`. If that works, **Vaenyx is fine** and the problem is
between your other device and this computer — everything below is about that
gap, and nothing is wrong with the app.

- **The internet's address books briefly said the address did not exist**
  (17 August 2026). Your Vaenyx address lives in a public address book. For a
  few hours the big public lookup services had "no such address" remembered for
  it, while the master copy was correct the whole time. About one lookup in
  three failed, and a browser that hears "no such address" remembers it for
  minutes — so it felt completely dead rather than intermittent.
  - **The tell:** `ERR_NAME_NOT_RESOLVED` or `DNS_PROBE_FINISHED_NXDOMAIN` in
    the browser, while the computer running Vaenyx is plainly fine.
  - **The fix: none needed, and none possible.** Nothing on your side is
    broken, and nothing you change will speed it up — those remembered answers
    expire by themselves, usually within a few hours. Re-publishing the address
    was tried and did not help.
  - **Meanwhile:** on the computer Vaenyx runs on, use `http://127.0.0.1:3000`.
    That never touches the address book at all.
  - **How it was proved**, if it ever needs proving again: ask a name you know
    is good, a name you know is fake, and the address in question — a dozen
    times each. Good name failing 0/12, fake name failing 12/12 and yours
    failing 5/12 is the signature of this, and it rules out your router, your
    network and the app in one pass.

- **A half-finished Tailscale upgrade** (4 August 2026). Vaenyx's own install
  button re-ran the Tailscale installer over a working copy and told Windows
  not to reboot. Windows then sat waiting to swap the network driver, so
  Tailscale's background service could never finish starting and the remote
  address stopped working. Restarting the _service_ could not fix it.
  - **The tell:** the address stops resolving right after anything installed or
    updated Tailscale, and the computer has not been restarted since.
  - **The fix:** restart Windows. Then, if the address still does not open,
    double-click `Vaenyx-Repair-Phone-Access.cmd` — it checks for exactly this
    before touching anything.
  - The cause was ours and is fixed; this entry stays because the same symptom
    follows any interrupted Tailscale update.

**What to expect from the waiting page now.** For the first six seconds it says
Vaenyx is starting up, because a restart really does take about ten. After
that it replaces that line with the real causes, in order, including the DNS
one and the address to type. It remembers across reopens, so a device that can
never connect shows the honest text immediately instead of restarting the
countdown every visit.

---

Manual for **v0.4.17.7-dev** · last updated 2027-01-02.
Keep this file up to date whenever a feature changes.


## Company Models

- The Owner connects a dedicated Mini PC in Suite under **AI Settings → Connection**. Keep the host token private. Existing Windows installations use the original account, launcher and binding. Do not initialize them again.
- For a new host, use Node.js 24 or later. In PowerShell run `.\packages\suite-host\company-local.ps1 -Binding <file> -Initialize` from the installed folder. Replace `<file>` with a new file path in a private local directory outside the repository and cloud sync. Add `-Runtime <directory>` for the installed local engine. Enter the Suite HTTPS origin, company ID and host token at the prompts. Restart with the same arguments without `-Initialize`. Keep the binding and its `.connections` file together. Windows protects both for this account.
- On that Mini PC, open Suite in the browser. If prompted, allow local network access for the trusted Suite site. The host accepts connection controls only on `127.0.0.1:18474`. Local inference uses `127.0.0.1:18473`. The Owner can connect, check, refresh, replace or disconnect Gemini, OpenAI, Anthropic and the installed local engine. API keys go encrypted to the local host. Connection checks read the catalogue without running a model. A failed replacement leaves the last connection intact. If the result is unknown, check the status before trying again.
- In **Assign**, choose models and a daily limit. Test each active assignment with fictional examples before applying it to authorized members. API task tests and use may cost money. A changed or removed credential requires affected assignments to be tested again. No model is silently substituted.
- The host handles text for mail classification and drafting, estimate text input, document type, voice rules and to-do matching. The last three require an explicit user action. Files and tools are not forwarded. Suite handles authorized tasks and results independently of personal models, CLI and App Relay. When offline the host stops processing. Review drafts before sending.

## Work App Server

- In Core open **AI Settings → App Server** or **Connection → AI App Server**. In Lite unlock the local console. Select **Manage Connections In Suite** to open your configured work site. A ready component still needs your own login.
- In Suite, company owners can preview recommendations under **Default Assign**. **Find Latest Models & Recommend** reads the models visible to the connected account. Refreshing does not run a task or change a selection.
- **Apply To All** publishes Primary choices for supported tasks, including the owner's. Each member needs an authorized connection and a successful test in the app. You can change Primary afterwards until the next update. Secondary stays unchanged.
- On the same computer choose Core or Lite in Suite, sign in with your own ChatGPT account and allow each App separately. Keep the Suite tab open. A phone or another computer cannot use this computer's work connection.
- Test the model for each task before use. The connection uses your plan allowance and may use extra credits if enabled. No automatic switch to the personal CLI or API keys.
- Disconnect from the work site when finished. A restart, expiry or loss of authorization requires reconnection. This local channel accepts text only. Your account binding stays on this computer without login tokens.

## App Relay And Direct API

- For a paired app, choose the default and optional per-job models in that app. Give additional access separately under App Relay → Usage → Manage Providers.
- API keys are encrypted and isolated by App profile. A connected key is not a passed capability test. The App sends its task and output/tool/file requirements; incompatible requirements fail rather than silently switching models. Actual model and routing revision accompany the response.
- Direct API remains independent when Vaenyx is offline. Automatic paid backup is off by default: it needs a separately selected compatible backup, advance paid authorization, an enforceable budget and atomic budget reservation. Unknown outcomes never automatically retry or switch.

- Apps can send an already-held image or PDF through the same private App request, with a SHA-256 digest and declared media type. Inline files are limited to 2 MiB each and 5 MiB combined (8 MB request limit); malformed, mixed-source, mismatched or oversized inputs stop before a model call. Existing authorized HTTPS references and research file references remain supported. Every CLI attachment is passed to the engine; an unsupported requirement fails explicitly.
