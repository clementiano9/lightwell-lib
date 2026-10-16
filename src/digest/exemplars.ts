// Second stage of the design gate: a prompt that no keyword caught still hands over a sheet when its sentence vector is
// closer to these requests for visual work than to the ordinary requests below them. The two lists are compared by the
// mean of the five nearest in each, so a sentence that merely sounds like instructions does not pass.
export const EXEMPLARS: readonly string[] = [
  "design a landing page for the product",
  "make this screen look cleaner and more modern",
  "pick a colour palette and typography for the brand",
  "sketch a few visual directions for the app icon",
  "generate an image in the style of my references",
  "the layout feels crowded, give it more breathing room",
  "restyle the interface so it feels warmer and calmer",
  "create a logo and wordmark for the project",
  "I don't like how this looks, try a different look",
  "use my saved references to guide the visual style",
  "build a mockup of the dashboard with a dark theme",
  "write the CSS to match this design",
  "animate the transition so it feels smooth and playful",
  "redo the poster with bolder type and a moodier palette",
  "draft wireframes for the onboarding flow",
  "improve the visual hierarchy and spacing of this page",
  "choose fonts and colours that suit the mood of the game",
  "give me three style options for the cover art",
  "run the UX design process for this app idea",
  "render a concept image with a warm grainy look",
];

// Everyday requests that are not about how something looks. They anchor the other side of the comparison.
export const CONTRAST: readonly string[] = [
  "fix the failing unit test in the parser",
  "refactor this function to remove the duplicated code",
  "explain why the server returns a 500 error",
  "write a script that renames the files in a folder",
  "add logging to the background worker",
  "summarise this document in three bullet points",
  "draft an email replying to the recruiter",
  "commit the changes and push the branch",
  "check the build logs and tell me what broke",
  "update the dependencies and run the tests",
  "write a cover letter for this job posting",
  "what is the difference between these two approaches",
  "review the pull request for bugs",
  "set up the database migration for the new column",
  "thanks, continue with the next step",
  "find where this variable is defined",
  "benchmark the query and report the timings",
  "configure the cron job and the environment variables",
  "translate this paragraph into plain english",
  "debug the crash when the file is missing",
];
