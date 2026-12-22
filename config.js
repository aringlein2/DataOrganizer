// The only file you need to edit. Nothing in here is secret, so it is safe in a public repo.
window.CONFIG = {
  // From Google Cloud > Google Auth Platform > Clients. Ends in .apps.googleusercontent.com
  clientId: "188526320138-5028d02mf6li9hbvbsughgr5vh6ild4h.apps.googleusercontent.com",

  // The main Google Drive folder. Paste its link or just its ID.
  folder: "https://drive.google.com/drive/folders/1aCuj_5BtB49SEWfEagPumJO6vr8VIIMQ",

  title: "Data Organizer",
  sender: "Andrew",

  // Subfolder names inside the main folder, in the order they appear on the page.
  categories: ["Apps", "Reports", "Decks", "Accounting"],

  // Google Sheet in the Projects folder. Needs a heading row with Name and Status.
  // Optional: Timeline or Due, Progress, Next step.
  trackerSheet: "Projects",

  // The app list. Paste a Google Sheet's link, or the name of a sheet in the Apps folder.
  // The page finds the name and link columns by itself. Optional columns: Notes, Updated, Added.
  appsSheet: "https://docs.google.com/spreadsheets/d/1riw4LLaV2GjueHPVLf32AKIvmWR4A1bh9xAibiPQ-io/edit?usp=sharing"
};
