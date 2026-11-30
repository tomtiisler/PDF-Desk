# PDF Desk

A free, private PDF tool that runs entirely in your browser.

- **Merge** any number of PDFs and images into one PDF
- **Arrange** pages: drag to reorder, rotate, duplicate, delete, insert blank pages
- **Edit** pages: add text (sans, serif or mono, bold, any size and colour), place images such as logos or signatures, cover areas, highlight
- **Save** the whole document or just the selected pages

## Privacy

Your files never leave your device. They are read, edited and saved by code running in your own browser, and nothing is uploaded.

This is enforced, not just promised:

- **Everything is self-hosted.** The two PDF libraries (pdf-lib and pdf.js) are in `vendor/`. The page loads no CDNs, analytics, web fonts or trackers.
- **A Content Security Policy** in `index.html` stops the browser from loading or sending anything to any other website. That includes scripts, images, fonts and network requests. Even a bug or a malicious PDF couldn't send your data elsewhere.
- **No referrer** is sent when you follow links away from the page.
- **Hardened PDF reading.** pdf.js is version 4.10.38, which includes the fix for CVE-2024-4367. JavaScript evaluation and XFA forms are also turned off.

Like any website, GitHub's servers see that someone loaded the page: your IP address and browser type. They never see your files or anything you do with them.

## Host it on GitHub Pages

1. Create a new repository on GitHub, for example `pdf-desk`.
2. Upload the **contents** of this folder to the repository root. You can drag the files into "Add file → Upload files".
3. Go to **Settings → Pages**. Under "Build and deployment", choose **Deploy from a branch**, pick `main` and `/ (root)`, then press **Save**.
4. After a minute your tool is live at `https://<your-username>.github.io/pdf-desk/`.

To run it on your own computer instead, open a terminal in this folder, run `python3 -m http.server`, then visit http://localhost:8000. Opening `index.html` directly from disk won't work, because browsers block module scripts on `file://` pages.

## Good to know

- **Cover hides things only visually.** The original text is still in the file underneath, so don't rely on it to redact sensitive information.
- **Character support.** Added text uses the standard PDF fonts, which cover Western European languages. Other characters are saved as "?".
- **Password-protected PDFs** can't be opened.

## Licences

- pdf-lib: MIT (`vendor/LICENSE-pdf-lib.md`)
- pdf.js: Apache 2.0 (`vendor/pdfjs/LICENSE`)
