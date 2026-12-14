# Editing the study site

You can change classes in the site, or edit the JSON files on GitHub. Both end up as the same files in this repo. A push to `main` runs the Pages workflow and redeploys [the live site](https://jmnco.github.io/final-exam-study/).

## Edit mode

Open **Edit** in the header.

- Rename a class in **Class name**. The tab updates immediately. The small score id on a topic does not change when you rename it, so saved quiz scores still match.
- Add, reorder, and delete classes, topics, questions, flashcards, passages, and tips.
- A question needs text, exactly four choices, one choice marked **Correct**, and an explanation. Until then it is a draft and the quiz skips it.
- A flashcard needs a deck, a term, and a definition. The example is optional.
- A passage needs text. Questions are optional. With no questions, you can still read it.
- Empty sections stay hidden on the class tab. An empty class shows **Coming soon / add your material**.
- Changes save in this browser’s localStorage right away. Use **Preview class** to study with them.
- **Download this class** or **Download all classes** if you want a copy. **Import JSON** or drop a file to load one class, or a full backup.
- **Reset this class** or **Reset to published version** throws away browser edits and loads the files currently deployed. That does not delete a commit already on GitHub. If you just published, wait until the Pages action finishes, or reset will bring back the older live copy.

## Publish to GitHub

Publish commits `data/index.json` and every `data/classes/*.json` to `main` in `jmnco/final-exam-study`. Pages then rebuilds.

The token is stored only in this browser’s localStorage. It is not written into the JSON and it is not sent anywhere except `api.github.com`. Clear it on a shared computer.

Create a fine-grained personal access token:

1. Open [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new) and generate a new token.
2. Resource owner: **jmnco**.
3. Repository access: **Only select repositories** → `final-exam-study`.
4. Repository permissions: **Contents → Read and write**. Metadata read is included automatically.
5. Generate the token, paste it in Edit → Publish, and choose **Save token in this browser**.

Fine-grained tokens usually start with `github_pat_`. **Check token** confirms the token can see the repo. **Publish to GitHub** makes one commit. If `main` is protected, publish will fail; export the JSON and commit it on the website instead.

## Edit the JSON on github.com

1. Open this repo and go to `data/classes/ap-lit.json`, `forensics.json`, `ap-physics-1.json`, or `class-4.json` and `class-5.json`.
2. Use the pencil (**Edit this file**).
3. Keep the shape below. Don’t remove a comma or the quiz can’t read the file.
4. Commit the change to the `main` branch.
5. Wait for the **Deploy GitHub Pages** action to finish.

To add a class from the website editor:

1. Add a new file `data/classes/biology.json` using **Add file → Create new file**.
2. Edit `data/index.json` and add `{ "id": "biology", "file": "biology.json", "name": "Biology", "short": "Bio", "accent": "#1d4f91" }` inside `classes`. `short` is the tab label. `accent` is a `#rrggbb` color for that class. Both are optional.
3. Commit both to `main`. Edit mode’s Publish button writes the index and the class files in one commit, which is easier if you are changing several files.

Rename a class by changing `name` in `data/index.json` and `class` inside the class file. They should match.

## Class file shape

```json
{
  "class": "Biology",
  "about": "One sentence about the exam.",
  "topics": [
    {
      "id": "cells",
      "name": "Cells",
      "priority": true,
      "questions": [
        {
          "q": "Question text",
          "choices": ["First", "Second", "Third", "Fourth"],
          "answer": 0,
          "explanation": "Why the first choice is right."
        }
      ]
    }
  ],
  "flashcards": [
    {
      "deck": "Vocabulary",
      "term": "Osmosis",
      "definition": "What it means.",
      "example": "Optional example."
    }
  ],
  "passages": [
    {
      "title": "A short title",
      "type": "prose",
      "note": "Optional note.",
      "text": "The passage itself.\nLine breaks are kept.",
      "questions": []
    }
  ],
  "tips": ["A short reminder for test day."]
}
```

`answer` is the choice number starting at 0. The quiz shuffles that order when you play, so leave it as the index in the file. `priority: true` badges the topic **On the study guide**. `type` is usually `poem` or `prose`.

A full backup from **Download all classes** looks like:

```json
{
  "classes": [
    {
      "id": "ap-lit",
      "file": "ap-lit.json",
      "name": "AP Literature & Composition",
      "data": { "class": "AP Literature & Composition", "about": "", "topics": [], "flashcards": [], "passages": [], "tips": [] }
    }
  ]
}
```

Importing that backup replaces every class in the browser. Publish after that if the live site should match.
