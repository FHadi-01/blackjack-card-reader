# Blackjack odds

Tools that run on your own PC. Double-click `Start live reader.cmd` and use the links at the top of the page:

- **Live reader:** watches a mirrored iPad playing Blackjackist, reads the cards, points at the best move and saves every hand. A click in the picture taps the iPad, and it can also press the buttons by itself.
- **Practice table:** a blackjack table where the autopilot finds the best move and plays it by itself, or you play and it checks you.
- **Analysis:** everything measured so far, next to what perfect play and ordinary luck would give.
- **Calculator:** you enter the cards by hand. Double-click `index.html`. There is nothing to install, and it works offline.

In the real game it points and you press, on the iPad or [from this PC](#press-the-ipads-buttons-from-here), unless you start pressing by itself.

## Live reader

It needs [Node.js](https://nodejs.org) and a way to show the iPad on this PC:

- **Wi-Fi:** an AirPlay receiver such as [uxplay-windows](https://github.com/leapbtw/uxplay-windows) (`winget install leapbtw.uxplay`). The iPad and PC must be on the same network.
- **Cable:** a USB-C or Lightning to HDMI adapter and an HDMI capture stick. A plain charging cable cannot carry the picture.

1. Double-click `Start live reader.cmd` and leave its black window open.
2. On the iPad, open Control Center, tap Screen Mirroring and pick this PC.
3. Press **Choose the iPad window** and pick the window with the iPad picture. For a capture stick, press **Use an HDMI capture stick**.
4. In the game, leave **ZOOM** at the bottom left unticked. Zoom moves everything, so the reader cannot find the cards; the page tells you when it is on.
5. Play. Keep the iPad window open and not minimized, with the blue table at least 420 pixels wide, better 600.

A tick beside a total means the cards agree with the total the game shows. If one card cannot be read, it is worked out from that total. If that is not possible, the page asks you once and remembers the answer. Tap any card to correct it. A finished hand can be corrected later: see [your hands](#correct-a-saved-hand).

While the dealer's arm covers the face-up card, its value comes from the small total badge beside it.

**Point at the best move** draws over the iPad picture: a glowing frame on the right button and a ring round your bet with your chances to win, draw and lose. **Say it out loud** speaks the move. It calls a move only when it knows your cards and the dealer's card, your total matches the game's, and it is your turn. When the game offers insurance, it points at **No** or **Yes** and shows the numbers behind that.

### What to bet

While the game waits for your bet, the page says how much to put down, beside the picture and on the betting circle. It weighs your edge on the next hand against your chips:

- **The house has the edge**, which is nearly always: the least this table takes, 1,000 chips. Any bigger bet loses more on average.
- **You have the edge:** more, up to 10,000, at half of what the Kelly rule gives. With 100,000 chips it takes an edge of about 4% before that is more than 1,000.

### Correct a saved hand

Under **Your hands so far**, press **Edit** beside a hand to change the cards, the result, the bet or the profit. Write cards like `10♠ 7♣` or `10s 7c`; the suit may be left out, and `?` is a card nobody saw. The result and the profit follow the cards until you choose them yourself. All totals, graphs and the card count of this session follow. **Show all hands** lists the older ones too.

### Card count

Counting starts at 0 with every new session, which is each time you open the page. **Cards played** shows how many of the 312 cards are gone and how many of each card are left. It starts again by itself when the discard tray is seen empty, or when you press **Start counting again**, for example at a new table. Cards dealt before you opened the page are not included.

The count only helps if used cards really stay out of the deck. The page starts with **Deck carries over**, because the discard pile suggests it, and tests that while you play.

### Profit and loss

The page reads the number of chips under your picture. From that it knows your bet and what each round won or lost, including doubles, splits and insurance. **Profit and loss** shows this session, all sessions, and every round. Rounds where the number could not be read are counted in bets and listed as such. The table must be at least 520 pixels wide for this number.

The graph under it has two lines. **You** is what you really won or lost. **Best move every time** plays the same cards again with the best move at every step. A lucky wrong move can put your line above it for a while; only the long run counts. When the same cards are not enough to finish the round, or the best move was a split, it uses the average result of that move. Hands saved before this graph existed use the average cost of their mistakes.

### Press the iPad's buttons from here

The mirrored picture only goes one way. To press buttons, this PC becomes a Bluetooth mouse for the iPad. It needs no hardware or extra program, only Windows with Bluetooth on.

1. Start the live reader and choose the iPad window, as above.
2. At the bottom of the page, open **Press the iPad's buttons from here** and press **Connect the iPad**. On the iPad, open Settings, Bluetooth and tap the name of this PC. Accept the pairing question on both screens.
3. Go back to the game and press **Set the aim**. The pointer visits the four buttons. If it is on each one, press **Yes, use this**. If not, press **No, let me show you** and click the pointer's place in the picture four times.

The aim is remembered. Set it again after turning the iPad. If the black window was closed, start it again: the iPad then connects by itself.

**Click to tap:** a click in the picture taps the same place on the iPad. Keys: S stand, H hit, D double, P split, only while that button is lit. Each click or key is one tap. The tick under the picture turns this off.

#### Let it press by itself

> **Your account is at risk.** The game's terms ban bots, and accounts can be closed without warning. It has played over 100 hands by itself on a real iPad, including Split, Double, and No and Yes to insurance. Hit on a split ace has not come up there yet, so watch it.

Choose a bet from 1,000 to 10,000 chips, or tick **Bet what is advised instead**. Choose when it must stop, then press **Start pressing**. At the start of each hand it clears a leftover bet, places yours with the fewest chips, and presses Deal once the game shows it. If the game takes another amount than was meant, it stops after that hand. It never tries to bet more chips than you have.

**When the table is out of sight**, for example behind another window, it presses nothing. If the table is back within 10 seconds it goes on, after checking again that both other seats are free. Otherwise it stops.

**When your chips run out**, the game opens the window "Take into game". The autopilot then ticks **Auto-rebuy at table** and presses **Play**, each once, and goes on. It takes the amount the game has filled in. You can also press **Start pressing** while that window is open, as at a new table. It recognises the window by its texts, so it never presses a button in the store, and it does not buy in after your limit on hands or losses.

**Bet more when behind** is on until you untick it. For every 2 bets you are down since your last reset, it bets one bet more, up to 3 times your normal bet and never above the table's 10,000, and goes back to your normal bet once the loss is made up. Stopping, starting or reloading does not forget the loss. The page shows how far you are down and what it will bet next. A raised bet counts as several towards your loss limit. It does not change the odds. In 200,000 simulated runs of 200 hands at 1,000 chips:

| | Normal bet | Bet more when behind | Also when ahead |
|---|---|---|---|
| Runs that end ahead | 48% | 68% | 54% |
| Average result | −550 | −700 | −950 |
| Best 1 in 20 runs win at least | 26,000 | 28,000 | 59,000 |
| Worst 1 in 20 runs lose at least | 27,000 | 52,000 | 52,000 |
| Runs that hit a limit of 50 bets | 0.2% | 14% | 18% |

Each simulated run starts even.

**Bet more when ahead, at about even odds** is also on until you untick it. For every 4 bets you are up since your last reset, it bets one bet more, up to 3 times your normal bet. It does this only when the house keeps no more than half a percent on the next hand, which was so in about four of every five saved hands. It bets less again as your winnings shrink. You win more in good runs, but you give your winnings back more often, and on average you lose more.

**Stop after winning or losing an amount:** fill in how many chips, or leave it empty for no limit. Both count from the moment you press **Start pressing**, and it stops after the hand that reaches one. A new bet is never more than what is left of the amount you allow it to lose, but at least 1,000. A double, a split or insurance can still take the loss past it. The limits on hands and on bets down stay in force as well: whichever comes first stops it.

**Stop when the deck is finished** is on until you untick it. When the discard tray is emptied, the autopilot places no new bet and stops. **Cards played** then lists every card of that deck, so you can compare it with your own count. The dealer shuffles with about 75 of the 312 cards left, so those never come. The count is kept when you reload the page.

**When this page runs old code**, it says so at the top within two minutes, with a button to reload. An open page never changes by itself.

**Reset every statistic**, under the picture, stops the autopilot and puts hands, profit, the card count and how far you are behind back to zero. The old lists stay in the data folder under another name; the table pictures are deleted.

The moves stay the best ones: a riskier move only loses more.

It presses only while the picture proves all of this:

- Both other seats are free. The Star Tournament sidebar does not block autoplay.
- Your cards, the dealer's card and your total are certain.
- The words on the buttons are the expected ones, and the button is lit.

After every press it checks that the table did what the button says. If the aim is off, it stops instead of pressing on. It always has a limit on hands and on losses. If the game offers insurance, it chooses Yes or No from the displayed advice, presses once, and waits for the prompt to clear. It splits when that is the best available move, then plays each active hand.

**To stop it:** press Esc or **Stop**. Esc works only while this page is the window in front. Turning off Bluetooth on the iPad, or closing the black window, also stops it.

**If the pointer does not move or the iPad does not connect again:** in the iPad's Bluetooth settings, forget this PC, then pair again.

### What it saves

Everything stays in the `data` folder on this PC, which is never added to Git:

| File | What it holds |
|---|---|
| `rounds.jsonl` | One line per round: cards with suits, totals, result, your moves, the best moves, what each other move cost, and your bet, profit and chips. If a round is in there twice, the last line counts |
| `pictures/` | Two pictures per round, of the table only, named after the round's `id` in `rounds.jsonl`. About 0.1 MB each; can be switched off |
| `log-YYYY-MM-DD.jsonl` | Everything the live page noticed, one line per fact. See [the log](#the-log) |
| `samples.jsonl` | Cards you named for it |
| `practice.jsonl` | One line per hand from the practice table. Clearing it on the analysis page renames the old file and keeps it |

`edited: true` marks a round you corrected; `read` in it holds what the reader saw at first. `complete: false` marks a round where something was hidden or did not add up. Leave those out when training another reader. `best` in a round is what it would have won in bets with the best move every time, and how that was worked out.

#### The log

Every line has `time`, `session` and `type`. During a hand it also has `hand`, the same id as in `rounds.jsonl`. After a split, `which` says hand 1 or 2.

| `type` | What happened, with its fields |
|---|---|
| `session`, `setting` | The page opened (rules, deck, window size), or a choice was changed |
| `connected`, `disconnected`, `table` | The picture started or stopped; the table was found, lost, zoomed or too small |
| `hand`, `shuffle`, `recount` | A hand or the count started: `played`, `missed`, `running`, `count`; for `recount` also `why` |
| `card` | A card was read: `who`, `place`, `rank`, `suit`, `from` (picture, total, badge, you), `score`, `was` |
| `total`, `badge` | A number or word the game showed beside a hand |
| `buttons`, `turn`, `insurance` | Which buttons were lit, whose turn it was, whether insurance was offered |
| `advice` | `best`, and for each move its `value` and chance to `win`, `draw` and `lose`; also `bust`, `count`, `left` |
| `move` | What you did: `move`, `best`, `right`, `cost`, and `took` in milliseconds |
| `split`, `doubled` | You split or doubled |
| `chips`, `result`, `paid` | The number under your picture changed; how the hand ended; its bet and profit |
| `ipad`, `aim`, `press`, `pressing` | The Bluetooth mouse: connected, aimed, each press (`by` you or autopilot, `x`, `y`, `sent`), pressing by itself started or stopped |
| `wager` | The bet it advised: `bet`, `why`, your `edge` and `chips` |
| `correction`, `edited`, `trouble` | You corrected a card on the table; you corrected a saved hand; something could not be saved |

### Limits

- Made for the blue table with you alone in the middle seat. Other players' cards are not read.
- The chips on split hands are not read, so a double after a split is logged as a hit marked `unsure`, and its result counts as one bet.
- A round where insurance was offered is marked `insurance: true`. Its cost or gain is in the profit in chips, but not in the result in bets.
- Six or more cards in one hand, and split aces, have not been tried on real screenshots.

## Practice table and autopilot

Press **Start autopilot** and watch, or press **Deal** and play yourself (keys: S stand, H hit, D double, P split, Enter deal). Choose the speed, whether the deck carries over, the bet size, and when the autopilot must stop. At top speed it plays thousands of hands in a few seconds.

Beside the table you see what every move is worth, where the dealer will finish, the chance that the next card busts you, the cards left, and your edge on the next hand.

## Analysis

Choose the iPad hands or the practice hands. It shows your result against expected, normal luck and the best move every time, your profit in chips by session, day, starting hand and dealer card, your bets and chips over time, how hands ended, results by dealer card, starting hand and card count, each kind of move with its mistakes and their cost, whether the cards look fair, and whether the deck carries over. Hover over a chart for exact figures, or open **Show the numbers** under it.

It takes hundreds of thousands of hands before the small house edge shows through luck, so trust the expected figures more than a short run of results.

## For developers: connecting the autopilot to something else

`autopilot.js` decides and never touches a screen. Give it what is known (`view`) and it returns an `action` for a player to carry out. A player is any object with `act(action)`; the comment at the top of the file lists the fields. `practice.js` has a player that presses the practice table's buttons, and `live.js` has one that points. `presser.js` adds the safety rules for the real game, and `ipad-mouse.ps1` is the Bluetooth mouse.

## Using the calculator

1. Tap your two cards, then the dealer's face-up card. The page follows that order for you.
2. Read the best move, your chances if you stand, and the average result of each move for a 1 chip bet.
3. Tap any card you draw. If you split, press **I split this pair** and play each hand in turn.
4. Press **Next hand**.

**Reshuffled every hand** (the default) starts each hand from six full decks. **Deck carries over** keeps entered cards out until you press **New shuffle**. In that mode, enter the dealer's other cards at the end of each hand too; any card you leave out still counts as in the deck.

The rules at the bottom of the page can be changed at any time. A rule marked "Unconfirmed" is a common default that nobody has checked in the game yet.

## How accurate it is

- Stand, hit and double are exact for the cards entered.
- Split is a close estimate: it does not adjust the second hand's play for cards drawn to the first.
- Surrender is not covered. The calculator and the practice table have no insurance; the live reader does.
- The edge before a hand is exact on the live page and on the practice table at normal speeds. At top speed it is an estimate, usually within 0.1% and within about 0.2% late in the deck.

[TEST_RESULTS.md](TEST_RESULTS.md) compares the odds with a large simulation.

## Checks

These need [Node.js](https://nodejs.org) 22.13 or newer. Run `npm install` once first.

| Command | What it checks |
|---|---|
| `npm test` | The odds engine, the card reader against real screenshots, the practice table, the autopilot and its safety rules, the analysis and the local server |
| `npm run simulate` | The odds against random play; rewrites `TEST_RESULTS.md` |
| `npm run test:page` | Every page in Microsoft Edge, including the autopilot at work, whole hands through real screen capture, and pressing on a pretend iPad |
| `npm run lint` | Common coding mistakes |

GitHub runs all of these on every push and pull request, with a smaller simulation.

To teach the reader from new screenshots for good, add them to `tests/screens` with their cards in `labels.json`, then run `npm run build:model`.

## License

MIT. See [LICENSE](LICENSE). The typeface in `art/`, Libre Franklin, has its own [Open Font License](art/libre-franklin-licence.txt).

This project is not connected to the makers of Blackjackist. That game's terms do not allow bots or automation, and an account that uses them can be closed.
