# Data Organizer

A web page that shows what's in one Google Drive folder. It runs on GitHub Pages and has no server.
The repo holds no file names or data. The page loads them from Drive after someone signs in, and people only see files their own Google account can open.

## 1. Set up the Drive folder

Make one main folder with this inside:

    Main folder
    ├── Apps/          (with a Google Sheet named "App List")
    ├── Reports/
    ├── Decks/
    ├── Accounting/
    └── Projects/      (with a Google Sheet named "Project Tracker")

Share the main folder with your boss's Google account as **Viewer**.

**Project Tracker** columns, first row: `Project | Status | Progress | Next step | Due`
Status can be On track, Behind, Waiting on you, Up next or Done.

**App List** columns, first row: `Name | Link | What changed | Updated | Added`
Links must start with https://.

Both must be real Google Sheets. If you upload the Excel starter files, open each one in Drive, choose
**File > Save as Google Sheets**, then rename the copy if needed and delete the Excel file. Only the first tab is read.

For other files, the line under the name comes from the file's description in Drive
(right-click the file > File information > Details).

## 2. Set up Google sign-in (once)

At https://console.cloud.google.com:

1. Create a project.
2. In **APIs & Services > Library**, enable **Google Drive API** and **Google Sheets API**.
3. In **Google Auth Platform**, set the audience:
   - **Internal** if everyone is on the same Google Workspace. No warning screens.
   - **External** otherwise. Leave it in Testing and add your email and your boss's as test users.
4. In **Clients**, create an OAuth client of type **Web application**.
   Under **Authorized JavaScript origins** add `https://YOUR-GITHUB-NAME.github.io` (no slash or path after it).
5. Copy the client ID. You don't need the client secret. Never put it in this repo.

## 3. Fill in config.js

Paste the client ID and the main folder's link. Until both are filled in, the page shows sample files.

## 4. Publish

1. Create a GitHub repo and upload these files to it.
2. In **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.
3. The link is `https://YOUR-GITHUB-NAME.github.io/REPO-NAME/`.

## Good to know

- To add something, drop it in a folder. It shows up the next time the page loads.
- "New" and "Updated" compare against the last visit in that browser.
- Sign-in lasts about an hour, then the page asks for one click.
