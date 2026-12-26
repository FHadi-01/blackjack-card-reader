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

- Bots, macros and cheat tools are banned, and accounts can be closed without notice.
- Manual trackers aren't mentioned, so they are not explicitly allowed either.
- Our logger is therefore manual entry only. It never touches the game: no screen reading, no automation, no input to the game.

## Existing card logger

https://claude.ai/artifact/1EkSuGMkhLTK5wfUkR1ttd (private to the user's Claude account, so it may not open for every tool)

It tests:

- Whether the deck carries over. A yes takes about 60 hands; a clear no usually takes 150 or more.
- Whether the game is heavily rigged. This takes roughly 700 rounds.

## Still open

- Does the deck carry over between hands?
- What does a blackjack pay?
- What are the dealer soft 17, double and split rules?

No play results have been reported yet.
