# ResearchTrack

ResearchTrack is a private, browser-based workspace for research internships and
academic applications. It runs without a build step. Choose browser storage or a local account server.

## Start on your Mac

From the ResearchTrack folder, run the following command with Python 3.

```bash
python3 server.py
```

Open [localhost:8000](http://localhost:8000), choose a username and a password of at least 10 characters, and select **Create account**. Use **Sign in** on later visits. Stop the server with **Control + C**. Restart it with the same command to return to your saved workspace.

## Navigate the home screen

Hover over a section or focus it with Tab to preview its details in the center. Select a curved segment, its round icon, or its label. On the home screen, press **1** for Calendar, **2** for Tasks, **3** for Applications or **4** for WorkRooms. The wheel slides diagonally, keeping the selected segment facing the page. Calendar moves to the lower right, Tasks to the lower left, Applications to the upper right and WorkRooms to the upper left. Click the corner arrow or **ResearchTrack** to return home. Keyboard users can press Tab to move between controls and Enter to activate them. The interface follows your system’s reduced-motion preference.

| Position | Destination | What to do |
| --- | --- | --- |
| Center | Status & progress | See your submission percentage. Open the circle for upcoming deadlines, tasks and the application pipeline. |
| Upper left | Calendar | See application deadlines, follow-ups, tasks and events together. Add an event to a room or choose General. |
| Upper right | Tasks | Filter open and completed work, edit due dates and check off tasks. |
| Lower left | Applications | Track programs, update application status, open a WorkRoom or select Contacts. The three links under this segment open Discover, Fit Advisor and Source updates. |
| Lower right | WorkRooms | Reopen a workspace for a program or contact. |
| Top circle | Settings | Save a display name, institution and interests. Choose Workspace data for backups or Source feed for updates. Use the bottom tab to return home. |
| Bottom circle | AI Agent | Open Chats, select a conversation or start a new one. The curved top tab and Escape close the agent. |

The percentage counts Applied, Interview, Offer, Accepted and Rejected applications as submitted and divides by all tracked applications. For example, 2 submissions across 8 tracked programs display as 25%. The checklist in each application measures preparation separately.

### Try your first application

1. Open **Discover** and filter by discipline or country. Use **Add a link** for a program you found independently. The starter workspace already tracks the catalog programs.
2. Open **Applications** and edit a program. Set its status, deadline, supervisor and checklist. Use **Contacts** to add a researcher and follow-up date.
3. Use the room button beside the program or contact. Create and save a note, attach a file, then add a dated task and a calendar event.
4. Return home and open **Tasks** and **Calendar** to see the same items. Reopen the room from **WorkRooms** to see its own schedule.
5. For ongoing research, convert the room to a **WorkLab** and add paper or dataset links in Research. Export the source list for use with external tools.

### Use the agent

Open **Agent connection** and enter your webhook URL before sending a prompt. The conversation list keeps drafts and replies in memory for this tab, grouped by room. Reloading clears the chats. Each request sends only the current prompt, so include any context the agent needs. Review proposed tasks, events and contacts before adding them. Google settings and the email draft are in the bottom composer.

### Interface palette

The [Color Hunt palette](https://colorhunt.co/palette/e4eeeaa9cdb83e8e7e123b36) supplies the mist background `#E4EEEA`, sage segments `#A9CDB8`, jade segments `#3E8E7E` and dark green center `#123B36`.

## What it does

- Tracks applications, contacts, tasks, deadlines, documents, funding, and notes.
- Includes 22 source-linked opportunities across computing, physics, mathematics,
  biology, chemistry, engineering and interdisciplinary fields.
- Filters Discover by discipline, program type, country and deadline status.
- Keeps personal opportunities and their website, apply and lab links in the
  private workspace.
- Exports application data as JSON, CSV, and calendar files.
- Matches pasted CV text to catalog entries with a transparent, rule-based scorer.
- Checks a limited set of official program pages through GitHub Actions.

The advisor is not an admission predictor and does not send email. Research fit
and eligibility are shown separately. Program details and deadlines should always
be confirmed on the linked official page. The catalog is curated; it is not a
search engine for every opportunity on the web.

## Use browser storage instead

Open `index.html` in a browser. For HTTP-based testing, run:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

In static mode, workspace data, including opportunities added through **Add a link**, stays in
browser `localStorage`. CV text used by the advisor stays in the current tab and
is not included in exports. Back up your workspace before clearing browser data
or moving to another browser or device.

## Accounts and WorkRooms

Run `python3 server.py` from this directory and open `http://localhost:8000` to
create an account or sign in. This local server binds to loopback and stores
accounts and workspaces in SQLite under `~/.researchtrack`. Set
`RESEARCHTRACK_DATA` or `PORT` to override the location or port. Use a password
of at least ten characters. Static browser data stays separate. To transfer a
workspace, export its JSON and restore it in the destination account.

Open a WorkRoom from an application or contact. Notes support Persian and
English, tables, links, pasted images and individual passphrases. Save edits
before switching notes. Locking encrypts the body and leaves the title visible.
The Files tab supports attachments up to 1 MB, text editing, PDF/image previews and text
extraction from DOCX. For a PlanNet link, choose an action in the updated PlanNet
app and paste its copied link using **Insert action link**. Convert the room to a
WorkLab to collect sources, export their URLs and open NotebookLM.

## Optional integrations

- **Agent** accepts an HTTPS webhook (or localhost) that permits requests from
  the app origin. It receives JSON with a `prompt` and returns a `reply` string.
  A workflow can also return a `draft` with `subject` and `body`, or an
  `action` with `type` (task, event, contact), `title`, and an ISO date for an
  event. Users review proposals before adding them. A people-search webhook
  needs a search provider to retrieve current faculty and student profiles.
- **Google** requires a web OAuth client with the app origin registered. Enable
  Gmail API for mail. Enable Google Picker and Drive APIs for file selection
  and enter the project number and origin-restricted Picker key in AI Agent.
  Use localhost or HTTPS. The picker adds a selected file link to the editable
  prompt. Gmail shows the recipient, subject and body for confirmation before
  requesting authorization to send. Tokens are used in memory.
- **Research news** queries Crossref by field by default. An alternative endpoint
  receives the field query and returns an items array with title, url, source
  and date for each result.

## Tests

The parser and advisor tests require only Python 3 and Node.js:

```bash
python3 -m unittest discover -s tests -v
node tests/advisor.test.js
```

The optional UI smoke test requires Playwright and Chromium:

```bash
python3 tests/ui_smoke.py
```

To inspect source updates without changing tracked files:

```bash
python3 scripts/update_opportunities.py --dry-run
```

The updater only changes public catalog files after a source-specific parser
confirms the expected application cycle. Fetch or parse failures keep the last
verified data.

## Deployment

The workflow in `.github/workflows/site.yml` runs tests and refreshes monitored
public data on schedule. GitHub Pages deployment requires a manual workflow run.
Private browser data is never available to the workflow or committed to the
repository.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution notes and
[SECURITY.md](SECURITY.md) for reporting security issues.

## License

[MIT](LICENSE)
