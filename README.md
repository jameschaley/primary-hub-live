# Primary Hub Live

The small server that lets pupils join your Primary Hub lesson from their iPads.
It does one job: it passes messages between **your Primary Hub (on your computer)** and **the pupils' iPads**.
All marking, points, teams and SATs evidence stay in your Primary Hub, on your own computer, exactly as before.

- `public/index.html` – the page pupils see on their iPads
- `src/worker.js` and `src/room-core.js` – the relay (one "room" per class code)
- `wrangler.jsonc` – Cloudflare settings (you should not need to change anything)

## One-off setup (about 15 minutes)

### 1. Put these files on GitHub
1. On github.com click **New repository**. Call it `primary-hub-live`. Private is fine.
2. Click **uploading an existing file**, then drag in **everything from this folder** (the `src` and `public` folders as well as the loose files) and click **Commit changes**.
   Check that `wrangler.jsonc`, `src/worker.js`, `src/room-core.js` and `public/index.html` all appear in the repository.

### 2. Connect it to Cloudflare
1. Log in at dash.cloudflare.com (a free account is fine).
2. Go to **Workers & Pages → Create → Import a repository** (the wording can change slightly – you want "connect to Git").
3. Authorise GitHub, choose `primary-hub-live`, leave every setting as the default and click **Save and Deploy**.
   (The deploy command it suggests is `npx wrangler deploy` – that is correct.)
4. When it finishes, open the project and copy its address. It will look like
   `https://primary-hub-live.YOUR-NAME.workers.dev`

From now on, every time you change a file on GitHub, Cloudflare redeploys it automatically.

### 3. Tell Primary Hub where it lives
1. Open Primary Hub, click **Live Class** in the left menu.
2. Paste the address from step 2 and click **Save**.

### 4. Test it before a lesson
1. Click **Start live class**. A QR code and 4-letter code appear.
2. On **one iPad**, on the **school wifi**, scan the QR code and pick an emoji.
3. In Primary Hub choose a game, set **Play mode → Teams**, and start it. The question appears on the iPad.

If the iPad can't connect on school wifi but works on 4G, ask your IT lead to allow WebSocket connections to `*.workers.dev`.

## How a lesson runs
1. Start the live class and show the QR code on the board. Pupils scan it and tap **their emoji**. Names never appear on the iPads – only on your board.
2. Choose any game in **Teams** mode as normal.
3. Every question appears on every iPad. Everyone answers. Each correct pupil scores **1 point for themselves and 1 for their team**.
4. One pupil who got it right is picked to play the mini game. Their iPad shows **PLAY**, then becomes a controller while the game runs on the big screen.
5. Nobody correct? The game just moves on to the next question.

## Who gets picked? (fair turns)
Among the pupils who got the question right:
1. the pupil with the **fewest mini-game turns** (this carries across lessons, so it stays fair all term);
2. if tied, the pupil whose **team has had the fewest turns per member**;
3. if still tied, whoever has **waited longest**;
4. then random.

**Finale questions are different:** every pupil answers, and the finale is played by a pupil picked completely at random from everyone who got it right, whatever their team.

A pupil joining late is lifted to the lowest turn-count of the others so they can't take several turns in a row to "catch up".
The Live Class panel shows each pupil's turn count. **Reset turn counts** puts everyone level again.

## Privacy
- **No pupil names or data go online at all.** Each pupil is just an emoji on the iPad. Your Primary Hub knows which emoji belongs to which pupil, and only an anonymous random code travels over the internet. There are no accounts, passwords or tracking.
- The server holds nothing permanently: just the current question and the list of emoji so late joiners can catch up. A room is wiped after 8 hours of inactivity, and when you press **End class**.
- Answers are marked in Primary Hub, not on the iPads, so pupils can't read the answers from the page.
- Scores, teams and SATs evidence are saved only in Primary Hub on your computer.
- Do check with your school's data protection lead before using it with pupils.

## Costs
Cloudflare's free plan includes Durable Objects (this uses them) with a daily request allowance. A class of 30 uses a tiny fraction of it. If the allowance were ever exceeded, Cloudflare stops accepting requests until the next day rather than charging you.

## Troubleshooting
- **"No class found"** – the code was typed wrongly, or the teacher hasn't pressed Start live class yet.
- **An emoji is greyed out** – that emoji is already signed in on another iPad. Ask them to close it, or press **End class** and start again.
- **iPad stuck on "reconnecting"** – check wifi. It reconnects by itself and keeps the pupil's emoji.
- **Teacher computer reloads** – press **Start live class** again. You get the same code and the iPads rejoin by themselves.
