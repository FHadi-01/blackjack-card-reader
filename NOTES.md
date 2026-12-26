# Blackjack Card Reader: notes so far

Last updated: 2026-12-25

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

- Section 7.2(g) says users must not "cheat or use, develop or distribute automation software programs bots, macro software programs". Section 9.2 lets KamaGames block or close accounts without warning. Read on 2026-12-25.
- Manual trackers aren't mentioned, so they are not explicitly allowed either.
- On 2026-12-25 the user said they had checked the rules, found no ban risk, and asked for the live reader. It only looks at a mirrored picture: no input to the game.
- Later that day the user asked for base code that finds the best move and plays it. It plays the practice table. For the real game it only points at the button, for two reasons: iPad mirroring is one-way, so the PC cannot tap the iPad without extra hardware, and the terms name bots and macros.

## Blackjackist table (from the user's screenshots, 2026-12-25)

- The table says blackjack pays 3 to 2, and the dealer draws to 16 and stands on all 17s.
- Doubling 2 + 6 and doubling after a split were both offered.
- The discard tray was empty in the first hand and held cards later. The live reader uses an empty tray as the sign of a shuffle, and tests whether the deck really carries over.
- The rules above this section came from Texas Poker's blackjack, a different game by the same company.

## Existing card logger

https://claude.ai/artifact/1EkSuGMkhLTK5wfUkR1ttd (private to the user's Claude account, so it may not open for every tool)

It tests:

- Whether the deck carries over. A yes takes about 60 hands; a clear no usually takes 150 or more.
- Whether the game is heavily rigged. This takes roughly 700 rounds.

## Still open

- Does the deck carry over between hands?
- Should the autopilot ever press buttons in the real game? That needs hardware and puts the account at risk, so it is the user's decision.
- Do split aces get only one card each?
- What do these look like: a draw, a blackjack, an insurance offer, a dealer ace, and hands of five or more cards? The live reader has not been tested on them.
