# Final Exam Study

Live site: [https://jmnco.github.io/final-exam-study/](https://jmnco.github.io/final-exam-study/)

One tab per class. AP Literature, Forensics, AP Physics 1, AP Calculus AB, and AP Psychology are filled in. Each course opens on a short overview. Quizzes default to no timer (Off, or 30, 20, or 10 seconds). A study session on the overview runs cards, a short quiz, practice, and a review of misses. Calculus adds a calculator section. Physics and Psychology add practice sheets; Psychology’s formula groups are a quick reference. Empty sections stay hidden. On a phone, sections sit in a bar at the bottom, quiz answers stack, and flashcards swipe. Add it to the home screen from the browser menu.

Scores, card marks, and edits stay in the browser until you publish them.

## Add a class

Any of these work. The class file uses the same shape as `data/classes/ap-lit.json`: `class`, `about`, `topics`, `flashcards`, `passages`, and `tips`.

**On the site**

1. Open the class tab, or choose Edit and add a class.
2. Rename the tab in the class name field.
3. Add topics, questions, flashcards, passages, and tips. Incomplete questions stay saved but stay out of the quiz until they have text, four choices, a correct choice, and an explanation.
4. Or drop a JSON file onto the open slot or the Edit page.
5. Publish to GitHub when the live site should match. See [EDITING.md](EDITING.md).

**In the repo**

1. Add `data/classes/your-class.json`.
2. Add a row to `data/index.json`:

```json
{ "id": "biology", "file": "biology.json", "name": "Biology", "short": "Bio", "accent": "#1d4f91" }
```

3. Commit both files to `main`. GitHub Pages rebuilds from that push.

A topic with `"priority": true` is labeled exam-heavy on Calculus and study-guide on the other courses. Leave out a section, or use an empty array, and that part of the tab hides.

## Run it locally

```bash
npm install
npm test
npm run dev
```

Open http://localhost:5173/final-exam-study/

```bash
npm run build
npm run preview
```

The production build uses the base path `/final-exam-study/`, which matches the project site above.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` deploys `main` with GitHub Actions. In the repository settings, Pages → Build and deployment → Source must be **GitHub Actions**. After the first successful run, the site is at the link above.
