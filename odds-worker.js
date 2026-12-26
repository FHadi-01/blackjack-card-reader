/* Slow sums, kept off the page so it stays smooth. */
'use strict';
importScripts('engine.js', 'tracker.js', 'table.js', 'odds.js');
onmessage = ({ data }) => {
  const { id, type, rules } = data;
  try {
    let answer;
    if (type === 'reference') answer = Odds.reference(Blackjack, Tracker, Table, rules, 200000);
    else if (type === 'estimator') answer = Odds.edgeEstimator(Blackjack, rules);
    else if (type === 'edge') answer = Odds.preDeal(Blackjack, rules, data.counts);
    postMessage({ id, answer });
  } catch (e) { postMessage({ id, error: e.message }); }
};
