# Wiki styling

`Vector.css` restyles [wiki.tripsit.me](https://wiki.tripsit.me) to match tripsit.me (#12). It
lives here so changes to it are reviewed like any other change. The wiki only uses it once
someone pastes it in.

## What it changes

- **Around the article** (page background, sidebar, tabs, search box, footer): the website's
  night background and colours, and the website's logo with "Wiki" under it in place of the wiki's
  own logo image.
- **The article**: stays white, so infoboxes and other templates styled in
  `MediaWiki:Common.css` look as they do now. Links are the logo's violet, darkened to pass WCAG
  AA contrast on white. Red links (pages that don't exist yet) stay red.
- **Fonts**: headings in Space Grotesk and text in Inter, like the website, for readers who have
  them installed. Nothing is loaded from a font service, so the wiki doesn't send its readers'
  addresses to a third party.

It's written for the Vector (legacy) skin that the wiki uses (MediaWiki 1.46). It doesn't change
the skin's PHP or any server setting, so a MediaWiki upgrade can't break the wiki because of it;
at worst a renamed class leaves one part in the default look.

## Installing or updating it

You need to be in the wiki's `interface-admin` group to edit site CSS.

1. Open <https://wiki.tripsit.me/wiki/MediaWiki:Vector.css> and choose **Create** (or **Edit**).
2. Paste the whole of `Vector.css` from this folder and save it, with a summary such as
   "Match tripsit.me (TripSit/website#12)".
3. Reload any wiki page, bypassing the cache (Ctrl+Shift+R; Cmd+Shift+R on a Mac). MediaWiki can
   take a few minutes to serve the new stylesheet to everyone.

To undo it, blank the page or restore an earlier revision from its history.

## Changing it

Edit `Vector.css` here and open a pull request, then paste the merged version into the wiki.
Editing it only on the wiki means the next paste from here overwrites that edit.

The logo comes from `https://tripsit.me/assets/img/logo.png`. If that file moves, update the
`#p-logo` rule.
