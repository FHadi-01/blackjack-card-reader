# Calculated odds vs simulation

404.2 million random rounds, 4,000,000 for each situation and move. Made by `node simulate.js`.

- **Result: no mismatches** in 189 comparisons.
- Largest gap in an average result: 0.0020 chips per 1 chip bet.
- Largest gap in a win, draw or lose chance: 0.083 percentage points.
- 174 of 186 exact comparisons (93.55%) fall inside the 95% random-error range. About 95% should.

"Random error" is the 95% range that luck alone would explain. A mismatch is a gap of more than 4.5 standard errors.

## Whole game, always playing the best move

| Mode | Calculated | Simulated | Gap | Random error |
|---|---|---|---|---|
| Reshuffled every hand | -0.46% | -0.48% | -0.02% | ±0.06% |
| Deck carries over | -0.19% | -0.08% | 0.12% | ±0.45% |

Average result per round as a share of the starting bet, with the default rules. The carry-over row shuffles when fewer than 80 cards are left.

## Average result of each move

| Situation | Move | Calculated | Simulated | Gap | Random error | |
|---|---|---|---|---|---|---|
| 10+6 vs 10 | stand | -0.5410 | -0.5416 | -0.0007 | ±0.0008 | ok |
| 10+6 vs 10 | hit | -0.5347 | -0.5343 | +0.0004 | ±0.0008 | ok |
| 10+6 vs 10 | double | -1.0694 | -1.0692 | +0.0001 | ±0.0016 | ok |
| 10+2 vs 3 | stand | -0.2545 | -0.2545 | +0.0001 | ±0.0009 | ok |
| 10+2 vs 3 | hit | -0.2314 | -0.2312 | +0.0002 | ±0.0009 | ok |
| 10+2 vs 3 | double | -0.4627 | -0.4608 | +0.0019 | ±0.0019 | ok |
| 5+6 vs 6 | stand | -0.1508 | -0.1514 | -0.0005 | ±0.0010 | ok |
| 5+6 vs 6 | hit | +0.3413 | +0.3420 | +0.0007 | ±0.0009 | ok |
| 5+6 vs 6 | double | +0.6827 | +0.6836 | +0.0009 | ±0.0018 | ok |
| 5+4 vs 2 | stand | -0.2895 | -0.2900 | -0.0005 | ±0.0009 | ok |
| 5+4 vs 2 | hit | +0.0779 | +0.0784 | +0.0005 | ±0.0009 | ok |
| 5+4 vs 2 | double | +0.0702 | +0.0694 | -0.0007 | ±0.0019 | ok |
| A+7 vs 9 | stand | -0.1826 | -0.1836 | -0.0009 | ±0.0009 | ok |
| A+7 vs 9 | hit | -0.0985 | -0.0987 | -0.0002 | ±0.0009 | ok |
| A+7 vs 9 | double | -0.2848 | -0.2841 | +0.0007 | ±0.0019 | ok |
| A+6 vs 4 | stand | -0.0737 | -0.0723 | +0.0014 | ±0.0009 | ok |
| A+6 vs 4 | hit | +0.0620 | +0.0614 | -0.0006 | ±0.0009 | ok |
| A+6 vs 4 | double | +0.1241 | +0.1235 | -0.0006 | ±0.0019 | ok |
| 10+10 vs 5 | stand | +0.6709 | +0.6707 | -0.0002 | ±0.0006 | ok |
| 10+10 vs 5 | hit | -0.8531 | -0.8532 | -0.0002 | ±0.0005 | ok |
| 10+10 vs 5 | double | -1.7061 | -1.7056 | +0.0005 | ±0.0010 | ok |
| 10+10 vs 5 | split | +0.5100 | +0.5101 | +0.0001 | ±0.0016 | ok |
| 8+8 vs 10 | stand | -0.5369 | -0.5364 | +0.0004 | ±0.0008 | ok |
| 8+8 vs 10 | hit | -0.5354 | -0.5346 | +0.0007 | ±0.0008 | ok |
| 8+8 vs 10 | double | -1.0707 | -1.0704 | +0.0003 | ±0.0016 | ok |
| 8+8 vs 10 | split | -0.4832 | -0.4838 | -0.0006 | ±0.0017 | ok |
| A+A vs 6 | stand | -0.1457 | -0.1460 | -0.0003 | ±0.0010 | ok |
| A+A vs 6 | hit | +0.1880 | +0.1874 | -0.0005 | ±0.0009 | ok |
| A+A vs 6 | double | +0.1907 | +0.1909 | +0.0002 | ±0.0019 | ok |
| A+A vs 6 | split | +0.6824 | +0.6815 | -0.0009 | ±0.0015 | ok |
| 9+9 vs 7 | stand | +0.3996 | +0.3997 | +0.0001 | ±0.0008 | ok |
| 9+9 vs 7 | hit | -0.5872 | -0.5871 | +0.0001 | ±0.0008 | ok |
| 9+9 vs 7 | double | -1.1744 | -1.1755 | -0.0011 | ±0.0016 | ok |
| 9+9 vs 7 | split | +0.3690 | +0.3704 | +0.0014 | ±0.0016 | ok |
| 2+2 vs A | stand | -0.6660 | -0.6663 | -0.0003 | ±0.0007 | ok |
| 2+2 vs A | hit | -0.2543 | -0.2542 | +0.0001 | ±0.0009 | ok |
| 2+2 vs A | double | -1.3320 | -1.3313 | +0.0007 | ±0.0015 | ok |
| 2+2 vs A | split | -0.4102 | -0.4096 | +0.0005 | ±0.0014 | ok |
| A+10 vs A | stand | +1.0388 | +1.0388 | -0.0001 | ±0.0007 | ok |
| 4+3+5 vs 2 | stand | -0.2892 | -0.2894 | -0.0002 | ±0.0009 | ok |
| 4+3+5 vs 2 | hit | -0.2520 | -0.2522 | -0.0002 | ±0.0009 | ok |
| A+2+3 vs A | stand | -0.6660 | -0.6664 | -0.0004 | ±0.0007 | ok |
| A+2+3 vs A | hit | -0.1710 | -0.1708 | +0.0002 | ±0.0009 | ok |
| 10+6 vs 10, low cards gone | stand | -0.7528 | -0.7525 | +0.0003 | ±0.0006 | ok |
| 10+6 vs 10, low cards gone | hit | -0.8125 | -0.8126 | -0.0001 | ±0.0005 | ok |
| 10+6 vs 10, low cards gone | double | -1.6250 | -1.6245 | +0.0004 | ±0.0011 | ok |
| A+A vs A, low cards gone | stand | -0.6379 | -0.6379 | -0.0000 | ±0.0008 | ok |
| A+A vs A, low cards gone | hit | -0.0681 | -0.0687 | -0.0006 | ±0.0009 | ok |
| A+A vs A, low cards gone | double | -0.4985 | -0.4988 | -0.0003 | ±0.0018 | ok |
| A+A vs A, low cards gone | split | +0.5987 | +0.5987 | +0.0000 | ±0.0014 | ok |
| 6+4 vs 10, low cards gone | stand | -0.7615 | -0.7615 | -0.0000 | ±0.0006 | ok |
| 6+4 vs 10, low cards gone | hit | +0.1135 | +0.1134 | -0.0002 | ±0.0008 | ok |
| 6+4 vs 10, low cards gone | double | +0.1856 | +0.1853 | -0.0003 | ±0.0017 | ok |
| 10+3 vs 2, tens gone | stand | -0.4762 | -0.4758 | +0.0004 | ±0.0009 | ok |
| 10+3 vs 2, tens gone | hit | -0.1561 | -0.1557 | +0.0005 | ±0.0009 | ok |
| 10+3 vs 2, tens gone | double | -0.4205 | -0.4199 | +0.0006 | ±0.0018 | ok |
| 7+7 vs 8, tens gone | stand | -0.5161 | -0.5159 | +0.0002 | ±0.0008 | ok |
| 7+7 vs 8, tens gone | hit | -0.1720 | -0.1718 | +0.0002 | ±0.0009 | ok |
| 7+7 vs 8, tens gone | double | -0.4277 | -0.4277 | -0.0000 | ±0.0018 | ok |
| 7+7 vs 8, tens gone | split | -0.2065 | -0.2064 | +0.0001 | ±0.0014 | ok |
| 5+6 vs A, 60 cards left | stand | -0.6214 | -0.6218 | -0.0004 | ±0.0008 | ok |
| 5+6 vs A, 60 cards left | hit | +0.1797 | +0.1803 | +0.0006 | ±0.0009 | ok |
| 5+6 vs A, 60 cards left | double | +0.2735 | +0.2731 | -0.0004 | ±0.0019 | ok |
| 8+8 vs 6, 60 cards left | stand | -0.1602 | -0.1598 | +0.0003 | ±0.0010 | ok |
| 8+8 vs 6, 60 cards left | hit | -0.3956 | -0.3954 | +0.0002 | ±0.0009 | ok |
| 8+8 vs 6, 60 cards left | double | -0.7912 | -0.7896 | +0.0016 | ±0.0018 | ok |
| 8+8 vs 6, 60 cards left | split | +0.3132 | +0.3125 | -0.0007 | ±0.0022 | ok |
| A+7 vs A, dealer hits soft 17 | stand | -0.2254 | -0.2262 | -0.0009 | ±0.0008 | ok |
| A+7 vs A, dealer hits soft 17 | hit | -0.1605 | -0.1606 | -0.0002 | ±0.0009 | ok |
| A+7 vs A, dealer hits soft 17 | double | -0.4178 | -0.4171 | +0.0008 | ±0.0018 | ok |
| A+A vs 6, soft 17 hit, split aces play on | stand | -0.1152 | -0.1163 | -0.0012 | ±0.0010 | ok |
| A+A vs 6, soft 17 hit, split aces play on | hit | +0.1895 | +0.1895 | -0.0001 | ±0.0009 | ok |
| A+A vs 6, soft 17 hit, split aces play on | double | +0.2063 | +0.2050 | -0.0013 | ±0.0019 | ok |
| A+A vs 6, soft 17 hit, split aces play on | split | +0.9851 | +0.9831 | -0.0020 | ±0.0026 | ok |
| 8+8 vs 10, no blackjack check | stand | -0.5728 | -0.5725 | +0.0003 | ±0.0008 | ok |
| 8+8 vs 10, no blackjack check | hit | -0.5714 | -0.5712 | +0.0002 | ±0.0008 | ok |
| 8+8 vs 10, no blackjack check | double | -1.1429 | -1.1438 | -0.0009 | ±0.0015 | ok |
| 8+8 vs 10, no blackjack check | split | -0.6096 | -0.6085 | +0.0011 | ±0.0015 | ok |
| 5+6 vs A, no blackjack check | stand | -0.7669 | -0.7673 | -0.0004 | ±0.0006 | ok |
| 5+6 vs A, no blackjack check | hit | -0.2089 | -0.2097 | -0.0007 | ±0.0009 | ok |
| 5+6 vs A, no blackjack check | double | -0.5319 | -0.5331 | -0.0011 | ±0.0018 | ok |
| 4+4 vs 5, no double after split | stand | -0.1563 | -0.1561 | +0.0002 | ±0.0010 | ok |
| 4+4 vs 5, no double after split | hit | +0.0836 | +0.0843 | +0.0007 | ±0.0009 | ok |
| 4+4 vs 5, no double after split | double | +0.0277 | +0.0267 | -0.0010 | ±0.0019 | ok |
| 4+4 vs 5, no double after split | split | -0.0064 | -0.0057 | +0.0007 | ±0.0018 | ok |
| 5+5 vs 6, double 10-11 only | stand | -0.1469 | -0.1478 | -0.0009 | ±0.0010 | ok |
| 5+5 vs 6, double 10-11 only | hit | +0.2994 | +0.2991 | -0.0003 | ±0.0009 | ok |
| 5+5 vs 6, double 10-11 only | double | +0.5989 | +0.5992 | +0.0004 | ±0.0018 | ok |
| 5+5 vs 6, double 10-11 only | split | +0.1022 | +0.1019 | -0.0004 | ±0.0021 | ok |
| A+10 vs 10, blackjack pays 1:1 | stand | +0.9256 | +0.9256 | -0.0000 | ±0.0003 | ok |
| A+10 vs 9, after a split | stand | +0.9387 | +0.9389 | +0.0002 | ±0.0002 | ok |
| A+10 vs 9, after a split | hit | +0.1567 | +0.1571 | +0.0004 | ±0.0009 | ok |
| A+10 vs 9, after a split | double | +0.2259 | +0.2250 | -0.0008 | ±0.0019 | ok |
| 8+8 vs 6, up to 4 hands | stand | -0.1575 | -0.1573 | +0.0002 | ±0.0010 | ok |
| 8+8 vs 6, up to 4 hands | hit | -0.4255 | -0.4264 | -0.0009 | ±0.0009 | ok |
| 8+8 vs 6, up to 4 hands | double | -0.8510 | -0.8517 | -0.0007 | ±0.0017 | ok |
| 8+8 vs 6, up to 4 hands | split | +0.4055 | +0.4055 | -0.0000 | ±0.0022 | estimate |

## Chances if you stand

| Situation | Outcome | Calculated | Simulated | Random error | |
|---|---|---|---|---|---|
| 10+6 vs 10 | win | 22.95% | 22.92% | ±0.04% | ok |
| 10+6 vs 10 | draw | 0.00% | 0.00% | ±0.00% | ok |
| 10+6 vs 10 | lose | 77.05% | 77.08% | ±0.04% | ok |
| 10+2 vs 3 | win | 37.27% | 37.28% | ±0.05% | ok |
| 10+2 vs 3 | draw | 0.00% | 0.00% | ±0.00% | ok |
| 10+2 vs 3 | lose | 62.73% | 62.72% | ±0.05% | ok |
| 5+6 vs 6 | win | 42.46% | 42.43% | ±0.05% | ok |
| 5+6 vs 6 | draw | 0.00% | 0.00% | ±0.00% | ok |
| 5+6 vs 6 | lose | 57.54% | 57.57% | ±0.05% | ok |
| 5+4 vs 2 | win | 35.53% | 35.50% | ±0.05% | ok |
| 5+4 vs 2 | draw | 0.00% | 0.00% | ±0.00% | ok |
| 5+4 vs 2 | lose | 64.47% | 64.50% | ±0.05% | ok |
| A+7 vs 9 | win | 34.98% | 34.93% | ±0.05% | ok |
| A+7 vs 9 | draw | 11.78% | 11.79% | ±0.03% | ok |
| A+7 vs 9 | lose | 53.24% | 53.28% | ±0.05% | ok |
| A+6 vs 4 | win | 39.80% | 39.86% | ±0.05% | ok |
| A+6 vs 4 | draw | 13.03% | 13.06% | ±0.03% | ok |
| A+6 vs 4 | lose | 47.17% | 47.08% | ±0.05% | ok |
| 10+10 vs 5 | win | 77.93% | 77.91% | ±0.04% | ok |
| 10+10 vs 5 | draw | 11.23% | 11.24% | ±0.03% | ok |
| 10+10 vs 5 | lose | 10.84% | 10.85% | ±0.03% | ok |
| 8+8 vs 10 | win | 23.16% | 23.18% | ±0.04% | ok |
| 8+8 vs 10 | draw | 0.00% | 0.00% | ±0.00% | ok |
| 8+8 vs 10 | lose | 76.84% | 76.82% | ±0.04% | ok |
| A+A vs 6 | win | 42.72% | 42.70% | ±0.05% | ok |
| A+A vs 6 | draw | 0.00% | 0.00% | ±0.00% | ok |
| A+A vs 6 | lose | 57.28% | 57.30% | ±0.05% | ok |
| 9+9 vs 7 | win | 63.06% | 63.06% | ±0.05% | ok |
| 9+9 vs 7 | draw | 13.83% | 13.85% | ±0.03% | ok |
| 9+9 vs 7 | lose | 23.11% | 23.09% | ±0.04% | ok |
| 2+2 vs A | win | 16.70% | 16.68% | ±0.04% | ok |
| 2+2 vs A | draw | 0.00% | 0.00% | ±0.00% | ok |
| 2+2 vs A | lose | 83.30% | 83.32% | ±0.04% | ok |
| A+10 vs A | win | 69.26% | 69.25% | ±0.05% | ok |
| A+10 vs A | draw | 30.74% | 30.75% | ±0.05% | ok |
| A+10 vs A | lose | 0.00% | 0.00% | ±0.00% | ok |
| 4+3+5 vs 2 | win | 35.54% | 35.53% | ±0.05% | ok |
| 4+3+5 vs 2 | draw | 0.00% | 0.00% | ±0.00% | ok |
| 4+3+5 vs 2 | lose | 64.46% | 64.47% | ±0.05% | ok |
| A+2+3 vs A | win | 16.70% | 16.68% | ±0.04% | ok |
| A+2+3 vs A | draw | 0.00% | 0.00% | ±0.00% | ok |
| A+2+3 vs A | lose | 83.30% | 83.32% | ±0.04% | ok |
| 10+6 vs 10, low cards gone | win | 12.36% | 12.38% | ±0.03% | ok |
| 10+6 vs 10, low cards gone | draw | 0.00% | 0.00% | ±0.00% | ok |
| 10+6 vs 10, low cards gone | lose | 87.64% | 87.62% | ±0.03% | ok |
| A+A vs A, low cards gone | win | 18.11% | 18.11% | ±0.04% | ok |
| A+A vs A, low cards gone | draw | 0.00% | 0.00% | ±0.00% | ok |
| A+A vs A, low cards gone | lose | 81.89% | 81.89% | ±0.04% | ok |
| 6+4 vs 10, low cards gone | win | 11.93% | 11.93% | ±0.03% | ok |
| 6+4 vs 10, low cards gone | draw | 0.00% | 0.00% | ±0.00% | ok |
| 6+4 vs 10, low cards gone | lose | 88.07% | 88.07% | ±0.03% | ok |
| 10+3 vs 2, tens gone | win | 26.19% | 26.21% | ±0.04% | ok |
| 10+3 vs 2, tens gone | draw | 0.00% | 0.00% | ±0.00% | ok |
| 10+3 vs 2, tens gone | lose | 73.81% | 73.79% | ±0.04% | ok |
| 7+7 vs 8, tens gone | win | 24.20% | 24.21% | ±0.04% | ok |
| 7+7 vs 8, tens gone | draw | 0.00% | 0.00% | ±0.00% | ok |
| 7+7 vs 8, tens gone | lose | 75.80% | 75.79% | ±0.04% | ok |
| 5+6 vs A, 60 cards left | win | 18.93% | 18.91% | ±0.04% | ok |
| 5+6 vs A, 60 cards left | draw | 0.00% | 0.00% | ±0.00% | ok |
| 5+6 vs A, 60 cards left | lose | 81.07% | 81.09% | ±0.04% | ok |
| 8+8 vs 6, 60 cards left | win | 41.99% | 42.01% | ±0.05% | ok |
| 8+8 vs 6, 60 cards left | draw | 0.00% | 0.00% | ±0.00% | ok |
| 8+8 vs 6, 60 cards left | lose | 58.01% | 57.99% | ±0.05% | ok |
| A+7 vs A, dealer hits soft 17 | win | 28.58% | 28.53% | ±0.04% | ok |
| A+7 vs A, dealer hits soft 17 | draw | 20.30% | 20.31% | ±0.04% | ok |
| A+7 vs A, dealer hits soft 17 | lose | 51.12% | 51.16% | ±0.05% | ok |
| A+A vs 6, soft 17 hit, split aces play on | win | 44.24% | 44.18% | ±0.05% | ok |
| A+A vs 6, soft 17 hit, split aces play on | draw | 0.00% | 0.00% | ±0.00% | ok |
| A+A vs 6, soft 17 hit, split aces play on | lose | 55.76% | 55.82% | ±0.05% | ok |
| 8+8 vs 10, no blackjack check | win | 21.36% | 21.37% | ±0.04% | ok |
| 8+8 vs 10, no blackjack check | draw | 0.00% | 0.00% | ±0.00% | ok |
| 8+8 vs 10, no blackjack check | lose | 78.64% | 78.63% | ±0.04% | ok |
| 5+6 vs A, no blackjack check | win | 11.65% | 11.63% | ±0.03% | ok |
| 5+6 vs A, no blackjack check | draw | 0.00% | 0.00% | ±0.00% | ok |
| 5+6 vs A, no blackjack check | lose | 88.35% | 88.37% | ±0.03% | ok |
| 4+4 vs 5, no double after split | win | 42.18% | 42.19% | ±0.05% | ok |
| 4+4 vs 5, no double after split | draw | 0.00% | 0.00% | ±0.00% | ok |
| 4+4 vs 5, no double after split | lose | 57.82% | 57.81% | ±0.05% | ok |
| 5+5 vs 6, double 10-11 only | win | 42.65% | 42.61% | ±0.05% | ok |
| 5+5 vs 6, double 10-11 only | draw | 0.00% | 0.00% | ±0.00% | ok |
| 5+5 vs 6, double 10-11 only | lose | 57.35% | 57.39% | ±0.05% | ok |
| A+10 vs 10, blackjack pays 1:1 | win | 92.56% | 92.56% | ±0.03% | ok |
| A+10 vs 10, blackjack pays 1:1 | draw | 7.44% | 7.44% | ±0.03% | ok |
| A+10 vs 10, blackjack pays 1:1 | lose | 0.00% | 0.00% | ±0.00% | ok |
| A+10 vs 9, after a split | win | 93.87% | 93.89% | ±0.02% | ok |
| A+10 vs 9, after a split | draw | 6.13% | 6.11% | ±0.02% | ok |
| A+10 vs 9, after a split | lose | 0.00% | 0.00% | ±0.00% | ok |
| 8+8 vs 6, up to 4 hands | win | 42.13% | 42.13% | ±0.05% | ok |
| 8+8 vs 6, up to 4 hands | draw | 0.00% | 0.00% | ±0.00% | ok |
| 8+8 vs 6, up to 4 hands | lose | 57.87% | 57.87% | ±0.05% | ok |
