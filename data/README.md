# Results

`results.csv` has one row for every plan an AI handed in.

| Column | Meaning |
|---|---|
| day | When it was tested |
| ai, model | The AI and the exact version tested |
| job, emergency | The kind of work, and the story it was tested with |
| try | `fight` is the first try, used in the game. `second try` is a repeat |
| worked, reason | Did the plan work in the simulation, and why or why not |
| saved, out_of | People, planes or hours saved, out of the total |
| marks_result, marks_quality, marks_speed, marks_total | Judges' marks: three out of 10, then the total out of 30 |
| seconds, cost_usd, tokens | Time taken, price paid and length of the answer. Blank when the AI ran out of time |
