# Checks to do on real devices

The automated tests run in desktop Chrome, so a few things can only be checked on a real iPad or Android phone. Do these after a change that touches them. Tick an item when it works, and note the date and device. If something fails, write down what happened under the item.

Before checking: open the app, close it, and open it again so the newest version loads. You should see the send button (an arrow out of a box) at the top right of an open project.

## Sending a project to another device

Added December 2026 (send button, Share fallback, and safer imports).

### iPad

- [ ] **Send a project with a big pattern PDF** (20 MB or more). Open the project, tap the send button, and expect one of these:
  - The share sheet opens, with AirDrop, Save to Files, and so on.
  - Or, if packing took too long, a message says "The file is ready." with a **Share** button. Tapping Share opens the share sheet.
- [ ] **Save to Files** from the share sheet, and check that the file is there, named "<project name> - Stitch Keeper.json".
- [ ] **Add the project from a file:** ⋯ → Add a project from a file, then pick the file in Files. It isn't greyed out, and the project opens with its PDF, size, sections, counters, and row.
- [ ] **Add the same file again:** the "replace or keep both" question fits on the screen and its buttons are easy to tap. Replace, then **Undo** in the message, brings the old version back.
- [ ] **The pattern viewer still works:** the PDF draws, with its text and fonts, and size highlighting shows. (The new security rules could block something only on older Safari.)

### Android (Chrome)

- [ ] **Send a project:** tap the send button. The share sheet opens and offers Quick Share, Drive, and so on. If Android doesn't allow sharing the file, it's saved to Downloads instead, and the message says so. Write down which one happened.
- [ ] **Add the project from a file:** ⋯ → Add a project from a file, then pick the file from Downloads or Drive. It shows up in the picker, and the project opens with its PDF, size, sections, counters, and row.
- [ ] **Add the same file again:** the question appears, and Replace, Keep both, and Undo work.

### PC to phone, the whole way

- [ ] Set up a pattern on the PC (size, sections, counters, and the highlight bar), send it, and open it on the phone. Everything matches, and the PDF opens on the right page.
- [ ] Knit a few rows on the phone, send it back to the PC, and add it there. The question warns if the PC's copy was changed after the file was made.

## Reading sizes in more patterns (pattern fixes, round 1)

Added December 2026. Saved patterns are read again the first time they're opened after this update.

### iPad

- [ ] **Which iPadOS is it?** Settings → General → About. The size reader needs iPadOS 15 or later (it uses a regex feature older Safari doesn't have). Write the version here.
- [ ] **HARVEST's 19 sizes:** open the size dialog. All 19 choices (0-6 mo to 6XL) fit or scroll, and are easy to tap.
- [ ] **Open a pattern you attached before the update, then tap Back within a second or two.** Open it again: its sizes are still found, and it doesn't say "no pattern text".
- [ ] **A pattern where you'd already chosen a size and the number of sizes changed** (Nova, Haze, Hold the Line, or HARVEST): a message says to choose your size again, and is there long enough to read.
- [ ] **A big old pattern** (Cozy Autumn Socks, 20 MB): note how long until the highlights appear after opening it, and that +1 and scrolling stay smooth meanwhile.

### Android (Chrome)

- [ ] **HARVEST's 19 sizes** in the size dialog on the phone, portrait: they fit or scroll, and Save can be reached.

## Erase all data

Added December 2026 (⋯ → Start over → Erase all data…).

### iPad (home-screen app)

- [ ] Erase all data: the "Erase all data?" dialog fits on the screen, Cancel changes nothing, and **Erase everything** reloads the app to an empty project list.
- [ ] After erasing, close and reopen the app: it's still empty, opens with no internet, and attaching a PDF works.

### Android (Chrome or the installed app)

- [ ] Same as the iPad: Cancel changes nothing, and **Erase everything** reloads to an empty list.
