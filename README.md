# Faradars Downloader (Chrome extension)

Scan a Faradars course page (while logged in), pick videos, download them
through Chrome, or export an IDM batch. Also produces an offline `index.html`
and a `chapters.json` you can import later without re-scanning.

Inspired by https://github.com/NabiKAZ/faradars-downloader (GPL-3.0).

---
دانلودر درس‌ها از فرادرس

**توجه: این افزونه فقط برای استفاده شخصی است در شرایطی که مثل من اکانت درست و حسابی فرادرس را تهیه کردید ولی به دلیل مشکل اینترنت امکان مشاهده‌ی فیلم‌ها را ندارید و مجبورید فیلم‌ها را با استفاده از این افزونه به صورت مجزا دریافت کنید و در کنار سایر محتوی استفاده کنید. به همین دلیل است که امکان دریافت فایل‌ها و تمرین‌ها را اضافه نکردم چون در این مدل استفاده نیازی به آن نیست.**

**هرگونه استفاده به نحوی که به هر شکلی به تولید کنندگان آموزش‌ها و محتوی و مجموعه فرادرس به هرشکل و فرمی آسیب وارد شود اعم از آسیب مالی یا معنوی ممنوع است.**


## Install
1. Put these files in one folder:
   `manifest.json`, `background.js`, `manager.html`, `manager.js`.
2. chrome://extensions → Developer mode → Load unpacked → pick the folder.

## Use
1. Log in to faradars.org.
2. Open a course page (sidebar with the chapter list visible).
3. Click the extension icon → a scan runs (~1 minute; don't touch the tab) →
   the manager tab opens.
4. In the manager:
   - **Global quality** – 720 or 480. Per-row dropdown overrides it.
   - **Select all / per-row checkbox** – choose what to download.
   - **Download selected** – via Chrome (skips files already downloaded,
     retries interrupted downloads up to 3×).
   - **Stop after current** – finishes the current file, then stops.
   - **Export IDM .bat** – writes `idm-download.bat` that queues every
     selected file in IDM (with folders and titles preserved) and opens IDM.
     Nothing starts downloading until you press *Start Queue*.
   - **Export index.html** – offline index of every video, linked to the
     local `.mp4` files. Put it at the root of the course folder.
   - **Export chapters.json** – full scan. Re-import later with
     **Import chapters.json** instead of re-scanning.

## Folder layout
```
Downloads/Faradars/
  index.html
  chapters.json
  1-<chapter title>/
    1.1-<video title>.mp4
    1.2-<video title>.mp4
  2-<chapter title>/
    2.1-<video title>.mp4
    ...
```

## Notes
- Chapters with no videos (quizzes, text lessons) still get a number, so the
  numbering matches the sidebar; they simply contain no files.
- Half-spaces (ZWNJ) are converted to spaces in filenames for compatibility.
- Only download content your account has access to, for personal use.

## If something breaks
- **Empty course list** – the sidebar markup changed; adjust `scanCourse` in
  `background.js`.
- **`Rejected filename`** – a new invisible character in titles; extend the
  strip list in `safeName` in `manager.js`.
- **`Got HTML`** – you're not logged in.
- **Download URLs expire** – re-scan; the scan captures fresh URLs.