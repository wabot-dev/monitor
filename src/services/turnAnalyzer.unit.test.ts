import test from 'node:test'
import assert from 'node:assert/strict'
import { aggregateTurns, analyzeTurns, percentile } from './turnAnalyzer'
import type { ILatencyItem } from '../repos/LatencyRepository'

const t = 1_000
type Type = ILatencyItem['type']
const item = (type: Type, createdAt: number, chatId = 'c1'): ILatencyItem => ({ chatId, type, createdAt })

test('simple single-round turn: human → bot', () => {
  const turns = analyzeTurns([item('humanMessage', t), item('botMessage', t + 5_000)])
  assert.equal(turns.length, 1)
  assert.equal(turns[0].answered, true)
  assert.equal(turns[0].latencyMs, 5_000)
  assert.equal(turns[0].supersededHumans, 0)
})

test('turn containing function calls includes tool time', () => {
  const turns = analyzeTurns([
    item('humanMessage', t),
    item('functionCall', t + 1_000),
    item('botMessage', t + 3_000),
  ])
  assert.equal(turns.length, 1)
  assert.equal(turns[0].latencyMs, 3_000)
})

test('consecutive turns are split by each bot reply', () => {
  const turns = analyzeTurns([
    item('humanMessage', t),
    item('botMessage', t + 1_000),
    item('humanMessage', t + 2_000),
    item('botMessage', t + 2_500),
  ])
  assert.equal(turns.length, 2)
  assert.deepEqual(
    turns.map((x) => x.latencyMs),
    [1_000, 500],
  )
})

test('double-send: second human is superseded, not a separate unanswered turn', () => {
  const turns = analyzeTurns([
    item('humanMessage', t),
    item('humanMessage', t + 60_000),
    item('botMessage', t + 63_000),
  ])
  assert.equal(turns.length, 1)
  assert.equal(turns[0].answered, true)
  assert.equal(turns[0].latencyMs, 63_000) // anchored at the FIRST human
  assert.equal(turns[0].supersededHumans, 1)
})

test('trailing humanMessage with no bot reply is an unanswered turn', () => {
  const turns = analyzeTurns([item('humanMessage', t), item('botMessage', t + 1_000), item('humanMessage', t + 2_000)])
  assert.equal(turns.length, 2)
  assert.equal(turns[0].answered, true)
  assert.equal(turns[1].answered, false)
  assert.equal(turns[1].latencyMs, null)
})

test('run with only humans and no bot anywhere is unanswered', () => {
  const turns = analyzeTurns([item('humanMessage', t), item('humanMessage', t + 1_000)])
  assert.equal(turns.length, 1)
  assert.equal(turns[0].answered, false)
  assert.equal(turns[0].supersededHumans, 1)
})

test('orphan botMessage with no open run is ignored', () => {
  const turns = analyzeTurns([item('botMessage', t), item('humanMessage', t + 1_000), item('botMessage', t + 2_000)])
  assert.equal(turns.length, 1)
  assert.equal(turns[0].latencyMs, 1_000)
})

test('aggregate separates answered latencies from unanswered count', () => {
  const turns = analyzeTurns([
    item('humanMessage', t),
    item('botMessage', t + 1_000),
    item('humanMessage', t + 2_000), // unanswered trailing
  ])
  const agg = aggregateTurns(turns)
  assert.deepEqual(agg.latenciesMs, [1_000])
  assert.equal(agg.unanswered, 1)
  assert.equal(agg.total, 2)
})

test('percentile of empty list is null', () => {
  assert.equal(percentile([], 50), null)
})

test('percentile p50 and p95 over a small set', () => {
  const sorted = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]
  assert.equal(percentile(sorted, 50), 500)
  assert.ok(percentile(sorted, 95)! >= 900)
})

test('empty input yields no turns', () => {
  assert.deepEqual(analyzeTurns([]), [])
})
