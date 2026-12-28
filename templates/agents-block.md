<!-- lightwell:start v1 (managed by `taste install agents-md`; edits inside are replaced) -->
## Lightwell taste library
The owner keeps design references in a local Lightwell library at {lib}.
- Ask when you are about to decide how something looks or reads (new screen, page, poster, logo, palette, type, illustration, motion, tone of copy), or when the owner mentions their taste or references. Search once per task, before writing, with no second search; a block starting with `Lightwell:` already in your context counts.
- Do not ask for bug fixes, logic, refactors, small edits to an existing look, or when the project's design system already answers it.
- To ask: run `taste digest --for "<task>"`, or call the MCP tool `search_references` (server `lightwell`), or `rg -il "<mood or colour word>" {lib}/frames`.
- Each frame is a markdown file whose frontmatter holds palette (hex), mood, tags, note and source; images are in {lib}/assets/<id>/.
- Use the palette hex values and mood words as constraints and name the references you used.
- Style tokens: {lib}/PATCH.md. Index: {lib}/INDEX.md.
<!-- lightwell:end -->
