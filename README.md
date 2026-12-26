# Blackjack odds

A blackjack win-chance calculator that runs in your browser on your own PC.

**To use it, double-click `index.html`.** There is nothing to install, and it works offline.

You enter every card by hand. The page never reads the screen, connects to a game or plays for you, and its security policy blocks all network requests.

## Using it

1. Tap your two cards, then the dealer's face-up card. The page follows that order for you.
2. Read the best move, your chances if you stand, and the average result of each move for a 1 chip bet.
3. Tap any card you draw. If you split, press **I split this pair** and play each hand in turn.
4. Press **Next hand**.

**Reshuffled every hand** (the default) starts each hand from six full decks. **Deck carries over** keeps entered cards out until you press **New shuffle**. In that mode, enter the dealer's other cards at the end of each hand too; any card you leave out still counts as in the deck.

The rules at the bottom of the page can be changed at any time. A rule marked "Unconfirmed" is a common default that nobody has checked in the game yet.

## How accurate it is

- Stand, hit and double are exact for the cards entered.
- Split is a close estimate: it does not adjust the second hand's play for cards drawn to the first.
- Insurance and surrender are not covered.

[TEST_RESULTS.md](TEST_RESULTS.md) compares the odds with a large simulation.

## Checks

These need [Node.js](https://nodejs.org) 22.13 or newer. Run `npm install` once first.

| Command | What it checks |
|---|---|
| `npm test` | The odds engine, including against a plain card-by-card calculation |
| `npm run simulate` | The odds against random play; rewrites `TEST_RESULTS.md` |
| `npm run test:page` | The page itself, in Microsoft Edge |
| `npm run lint` | Common coding mistakes |

GitHub runs all of these on every push and pull request, with a smaller simulation.
