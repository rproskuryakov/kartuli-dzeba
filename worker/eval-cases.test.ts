import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVAL_CASES } from './eval-cases.ts';
import { CATEGORY_VALUES, DISTRICT_VALUES, TIME_VALUES, WHEN_VALUES } from './structured-query.ts';

test('eval cases only expect values the schema allows', () => {
  for (const { phrase, expect } of EVAL_CASES) {
    if (expect.when) assert.ok(WHEN_VALUES.includes(expect.when), phrase);
    if (expect.timeOfDay) assert.ok(TIME_VALUES.includes(expect.timeOfDay), phrase);
    for (const d of expect.districts ?? []) assert.ok(DISTRICT_VALUES.includes(d as never), phrase);
    for (const c of expect.categories ?? []) assert.ok(CATEGORY_VALUES.includes(c as never), phrase);
  }
});

test('eval cases that expect related words or translations also expect a term', () => {
  for (const { phrase, expect } of EVAL_CASES) {
    if (expect.related || expect.translations) assert.ok(expect.terms?.length, phrase);
  }
});
