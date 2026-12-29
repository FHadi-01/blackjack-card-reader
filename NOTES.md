# Blackjack Card Reader: notes so far

Last updated: 2026-12-27

## Goal

Track the blackjack cards played in KamaGames' Texas Poker and estimate the chance of winning or losing. The user plays alone at a private table.

## Known rules (from the in-game rules screen)

- Six 52-card decks (312 cards).
- Payout is 1:1.
- The dealer gets one card face up and one face down.

The screen does not give a separate blackjack payout, a reshuffle policy, or the dealer soft 17, double and split rules.

## Does counting help?

- Counting only works if used cards stay out between hands.
- If the game reshuffles every hand, the count is useless and basic strategy is the best option.
- If the deck carries over, the edge from counting is roughly 1% at best.
- If a blackjack pays only 1:1, that costs about 2.3% compared with 3:2, which would probably wipe out that edge.

## Fairness and chips

- No solid evidence of rigging was found.
- KamaGames says its card generator is certified, but we did not find the certificate.
- KamaGames says chips can't be cashed out.

## Limits from the terms

Source: https://www.kamagames.com/terms

- Section 7.2(g) says users must not "cheat or use, develop or distribute automation software programs bots, macro software programs or other cheat utility software program or applications which are designed to modify the experience to the detriment of fair play". Section 9.2 lets KamaGames block or close accounts without warning. Read on 2026-12-25.
- These terms cover Blackjackist. KamaGames lists it as its own game on kamagames.com. The App Store names the seller as Wise Wave Corporation Limited, but that listing links to kamagames.com. Checked on 2026-12-25.
- Manual trackers aren't mentioned, so they are not explicitly allowed either.
- On 2026-12-25 the user said they had checked the rules, found no ban risk, and asked for the live reader. It only looks at a mirrored picture: no input to the game.
- Later that day the user asked for base code that finds the best move and plays it. It plays the practice table. For the real game it only pointed at the button, because the terms name bots and macros. See the next section for what changed.
- The App Store page says Blackjackist also runs on PC through Steam with the same account. The reader has not been tried on that version.

## Pressing the buttons on the iPad (decided 2026-12-26)

The user knew about the terms and the risk to the account, and chose to have the autopilot press the buttons on the iPad.

- Limits kept on purpose: only a table where both other seats are free, always a limit on hands (200 at most) and losses (50 bets at most), and a stop key. Nothing hides the autopilot from the game.
- **Tournament sidebar (updated 2026-12-27):** the user explicitly requested removal of this blocker because the panel cannot be dismissed. It no longer blocks starting or continuing autoplay, including when unreadable. Keep this decision in future updates.
- **How it presses:** Windows can act as a Bluetooth mouse by itself (HID over GATT, `ipad-mouse.ps1`), without hardware, a driver or admin rights. An earlier note said this needed hardware; that was wrong. The pointer is sent to absolute places. The [phoneuse](https://github.com/lxe/phoneuse) project (MIT licence) measured on iPhones that these land exactly. They do on the iPad too: six places, all within 0.1% of the screen (2026-12-27).
- **Why nothing was ever pressed until 2026-12-27:** in PowerShell, `[math]::Max(0, 0.3)` is 0, because the whole number 0 makes it use whole numbers. So every place became a corner of the screen, while the page said the press was sent. `0.0` and `1.0` fix it, and a test holds it.
- The mirrored picture is about 0.9 seconds late. The presser counts its waiting time from the last tap, and never repeats a move because of a flicker in a late picture.
- **Never push the pointer against the top edge** with ordinary mouse moves: that opens Notification Center over the game.
- **The buttons:** Stand, Hit, Split and Double share their places with Clear, Repeat, Double and Deal. The reader checks the words before every press.
- The pointer rests on empty carpet above the buttons, because a pointer on a button hides its word.
- After each press the table must do what the button says, or it stops and asks for a new aim. One case shows only the next time: a Double that lands on Hit and makes 21, because the hand ends the same way.
- **Tapping by hand (2026-12-26):** a click in the picture, or S, H, D or P, is one tap on the iPad. Allowed during a tournament too, because the person decides every tap. No key plays "the best move", on purpose.
- **The first aim** comes from the 2752 x 2064 screenshots: table at 444, 27.32 and 1.864 pixels per unit. The person confirms it before it is used.
- Windows sends the pointer to every device that joined, and a paired phone can join too. The iPad is picked by its name. On 2026-12-26 a real device joined for the first time; whether it was the iPad is not known.
- **Tested:** publishing the mouse on this PC, every rule, and whole hands on a pretend iPad through real screen capture.
- **Tested on the real iPad (2026-12-27):** pairing, pointing, and taps on the Chat and Dealer tabs. Five hands in a row by itself on a pretend iPad with a picture 0.9 seconds late.
- **Five whole hands by itself on the real iPad (2026-12-27, 11:03 to 11:05 UTC):** No to insurance (pressed once), 1,000-chip bets, Deal, Hit and Stand. Three wins, one blackjack, one draw: 51,000 to 55,500 chips. It stopped by itself at the limit of 5. The Star Tournament panel was showing.
- **Over 100 hands by itself on the real iPad (2026-12-27):** 8 doubles, 4 splits (aces, eights, twos, sevens) and No to 10 insurance questions, each pressed once. All 144 moves in the log were the best ones. Bets of 5,000, 7,000 and 8,000 chips were taken as meant.
- **Split aces (corrected 2026-12-28):** you may play on. In all 4 split-ace hands that were not 21 yet the game lit Stand, Hit and Double, and left Split dark. Until then the app assumed one card each and stood, which cost 0.4 to 0.5 of a bet on a low hand. Pressing Hit there has not been seen yet. With this rule the house edge of a fresh deck is 0.27%, not 0.46%. `TEST_RESULTS.md` still tests the engine with the old default.
- **Yes to insurance works on the real iPad (2026-12-28):** pressed three times in one deck, at 35.6% to 38.0% tens, and each time half a bet left the chips. It is right only above 33.3%.
- **A result that went out of sight (fixed 2026-12-28):** the picture stopped for 16 seconds during a doubled hand that won 4,000. How far you are up missed it, so the next bets were raised as if you were behind. The chips before the next bet now fill it in.

## The look (2026-12-26)

- The user found the first blue look bland and asked for a casino or Caesars Palace style. A palace with marble, columns and gold was made and rejected the same evening: "this looks horrible, forget my last idea, just make it look good".
- What stands now: neutral dark surfaces, one typeface (Libre Franklin, Open Font License, text in `art/`), no ornaments.
- Colour carries meaning. Each move has its own, as on a strategy card: Hit blue, Stand yellow, Double violet, Split pink. The top of the advice, the pointer on the picture and the buttons of the practice table all use it. Teal is won, coral is lost.
- The colours were checked for contrast, and the pairs in charts for colour blindness.

## Blackjackist table (from the user's screenshots, 2026-12-25)

- The table says blackjack pays 3 to 2, and the dealer draws to 16 and stands on all 17s.
- Doubling 2 + 6 and doubling after a split were both offered.
- The discard tray was empty in the first hand and held cards later. The live reader uses an empty tray as the sign of a shuffle, and tests whether the deck really carries over.
- The rules above this section came from Texas Poker's blackjack, a different game by the same company.

## What 20 more screenshots showed (2026-12-26)

- **Rows:** four cards fit in a row. The fifth starts a second row on top of the first and hides the suits behind it.
- **Draw:** its badge is the same dark blue as a loss. Only the cards tell them apart, so without the dealer's cards the result stays unknown.
- **Blackjack:** gold badge.
- **Insurance:** a purple "INSURE BET?" sign covers the total. Stand and Hit become No and Yes for half the bet. The dealer looks for blackjack straight after the answer.
- **Insurance is a bad bet** unless more than 1 in 3 unseen cards are worth ten. With six full decks it is about 31%, so the answer is nearly always No.
- **Splits:** the right hand is played first. A hand that goes bust is cleared away while the other plays on. A jack and a 10 can be split.
- **The deck probably carries over:** the discard tray was empty in one picture, and the pile then only grew through all later ones, over about 12 minutes. That shows no shuffle in between, but it is only the drawing on screen. The deck test in the live reader checks the cards themselves.
- **Window size:** tested on copies from 520 to 1600 pixels wide with samples that left the tested picture out. From 800 up, 98 of 101 cards were read, 3 were unsure and none were wrong. At 650 (table 440 wide) 86 were read, 15 were unsure or missed and none were wrong. At 520 one card was wrong, so the page now warns below a table width of 420.

## First evening on the real iPad (2026-12-26)

- Mirroring works with uxplay-windows. The first hands were read right.
- **Zoom:** the game has a ZOOM tick box. It makes the table about 1.8 times larger, wider than the screen, so nothing is where the reader looks. The page now notices the missing wooden rail and asks to turn it off. Reading the zoomed table would need a few full screenshots of it.
- **Two extra "?" cards** after the dealer's four: the dealer's pale sleeve was read as a second row. A second row hides the suits of the first, so it only counts when those are hidden.
- **A black jack taken for a face-down card (fixed 2026-12-28):** J♣ and J♠ have so much red near the top that the dealer's second card looked like a back and went missing (5 hands of 373). A card whose corner can be read is face up: on 604 saved pictures those jacks score 0.94 or more, real backs at most 0.54.
- **The red cut card** is a thin red line in the shoe, and is laid beside the discard tray when it comes up. That is far from every place the reader looks at for cards. It means the deck ends after this hand.
- **A "?" card in a finished split hand (fixed 2026-12-28):** the arm that pays the hand. Once the dealer has turned over and your cards make the total shown, a later card that cannot be read is left out.
- **Two extra "?" cards after your blackjack or bust (fixed 2026-12-28):** the arm that clears the table was counted as two cards "not seen". The dealer never draws then (checked on 333 saved hands: 70 of the 74 such hands show exactly two dealer cards, the other 4 were this mistake), so unreadable cards after the second are left out.
- **A finished hand counted twice (fixed 2026-12-29):** your fifth card starts a second row on top of the first. While the arm that pays you hid the end of the first row, its cards seemed to have the suits of the second row, so a won hand of six cards looked like a new deal and was saved again: 9 cards too many, and the false message that the game took 2,000 instead of 1,000. Such suits no longer count as a difference.
- **"Dealer's turn" while Stand and Hit were lit (fixed 2026-12-27):** the dealer's arm covered the face-down card in one picture, and that ended your turn for the rest of the hand. Now a second dealer card or a total of 17 or more must be read in three pictures, and lit Stand and Hit buttons prove it is your turn until a result shows.
- **Chips:** the number under the player's picture gives the bet and the profit of each round. It was read right in all 19 screenshots, at window sizes from 650 to 1300 pixels.

## Existing card logger

https://claude.ai/artifact/1EkSuGMkhLTK5wfUkR1ttd (private to the user's Claude account, so it may not open for every tool)

It tests:

- Whether the deck carries over. A yes takes about 60 hands; a clear no usually takes 150 or more.
- Whether the game is heavily rigged. This takes roughly 700 rounds.

## Still open

- Does the deck really carry over between hands? The discard pile says so; the cards have not confirmed it yet.
- A tap on a chip and then on the circle places that chip once (seen with the 1,000 chip on 2026-12-27). Bets made of several chips are not confirmed yet.
- What do these look like: split aces, the betting screen with chips down and Deal lit, a hand of six or more cards, and a dealer with five or more? The live reader has not been tested on them.

## Check of 180 rounds, and what came out of it (2026-12-27)

- **No sign of a rigged game.** 972 cards: ranks (p = 0.99) and suits (p = 0.43) are as even as chance. Never more than 6 copies of one card between shuffles. Busts when drawing: 31 of 109, 27 expected. Results from the last decision: 69 won, 67.5 predicted. In bets +7, where -0.7 was expected and luck alone gives 30 either way. Larger bets did not do unusually badly. This rules out heavy rigging only; a small bias takes many hundreds of rounds.
- **The chips were lost through the size of the bet:** +30,500 in rounds of up to 5,000 chips, -53,000 in rounds of 7,000 and 8,000.
- **The dealer's cards all stay in one row.** Only the player's fifth card starts a second one. The reader missed the dealer's fifth and sixth card in 7 rounds; fixed. Results were right, because they came from the badge.
- **The gold BLACKJACK sign hangs over the dealer's total** and was read as a dealer's 21 in 8 rounds, which made the analysis page count too many dealer blackjacks. Fixed, also for saved rounds.
- **Hit instead of Double** once (3 and 6 against 6): after a bet of 7,000 only 1,000 chips were left, so the game did not offer Double.
- **The buy-in window** ("Take into game") is found by its green button and three texts, not by where the table was, so the picture may change size. It opens when the chips are gone, covers the table and stopped the autopilot. Asked for by the user: tick Auto-rebuy and press Play. How a ticked box looks has not been seen; anything bright in the box counts. Not tried on the real iPad yet: on 2026-12-28 the loss limit (50 bets of 1,000, the whole buy-in) stopped the autopilot just as the window opened, and Start was disabled while the window covered the table. It can now be started there, the page says why it stopped, and limits of 100 and 250 bets can be chosen.
- **10/20 was read as 0/20** (ace and nine), so the total never matched and the autopilot waited forever. That total is the widest, and its 1 lay on the edge of the area searched. The player's area is now 8 units wider. The dealer's is not: there it picked up marks beside the total. Compared on 417 pictures: only the two misread 10/20 changed.
- **The count was about 50 cards behind** in the deck of 23:08, because reloading the page threw it away. It is now kept in the browser for 6 hours. Decks ended after roughly 220 to 240 cards, so about 75 are never dealt.
- **2 of 17 doubles were missed** by the look of the chips, which gave a wrong profit and once the false message that the game took 4,000 instead of 2,000. A second bet leaving your chips during the hand now proves a double. Rounds saved before stay as they were.
- **A double missed again (fixed 2026-12-29):** the chip number was out of sight for a moment during the hand, and then the second bet was not used as proof. A lost double counted as 2,000 instead of 4,000, and the next bet of 3,000 was read as 5,000, which stopped the autopilot. A short gap no longer matters; a gap of 5 seconds or more still does.
- **The deck test now says the deck carries over** (67 hands, score 3.2).
- **30 000 chips was read as 0** (2026-12-28): in another window size the number lay 3 units higher, its digits were cut off by the area searched, and the one 0 that was left counted as the whole number. The reader now tries several heights and refuses a number with a cut-off digit. Auto-rebuy and Play worked on the real iPad the same evening.
- **The whole table was placed up to 9 units too low** (2026-12-28), which hid the tops of the cards and was the real reason for the misread chips. Its height came from the lowest blue pixel, and blue chips in the player's tray touch the felt there. It now comes from the curved lower edge left and right of the tray. Compared on 608 pictures: no certain rank changed, and black suits of some 7s and 9s that were wrong are now right.
- **Spades were sometimes read as clubs** because one label was wrong: the dealer's 7 in screenshot 24 is a spade. Found while rebuilding the samples at the corrected height. Suits do not change the count or the advice.
- **Bet more when behind:** asked for by the user, who was told it loses more on average. The numbers are in the README.
- **Raised bets are capped at 3 normal bets (2026-12-28):** asked for by the user after a deck where half the hands were played at 10,000 and 37,000 chips were lost. The game also filled the chips up to 50,000 by itself in that deck, without its window, so the balance alone does not show a loss.
- **Bet more when ahead (2026-12-28):** also asked for by the user. With the same steps as when behind, only 39% of simulated runs ended ahead and 37% hit a limit of 50 bets, so it uses 1 extra bet per 4 bets up and at most 3 normal bets (60% and 24%).

## Automatic insurance (2026-12-27)

The user requested automatic Yes/No and split handling. Insurance now follows the same advice shown by the live page, after a stable recognized prompt and lit target. It sends one answer per hand, tolerates delayed or unreadable frames, and stops if the prompt persists after the response timeout. The tournament sidebar remains non-blocking. Splits and doubles are exercised by the presser simulation.
