import assert from 'node:assert/strict'
import test from 'node:test'
import { isReactiveSchema } from '@openuidev/lang-core'
import { Renderer } from '@openuidev/react-lang'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import 'tsx/esm'

// The production build keeps only the schema and browser bundle.
const { library } = await import('../../packages/ui/index.tsx')

test('only editable props preserve OpenUI assignments', () => {
  const bindings = []
  for (const [name, component] of Object.entries(library.components)) {
    for (const [prop, schema] of Object.entries(component.props.shape)) {
      if (isReactiveSchema(schema)) bindings.push(name + '.' + prop)
    }
  }
  assert.deepEqual(bindings.sort(), ['Input.value', 'Records.selected', 'Select.value', 'Upload.value'])
})

test('the official renderer accepts nullable slots, SQL aliases and empty results without a DOM', () => {
  const response = [
    'root = App([summary, history, chart, table])',
    '$id = ""',
    'summary = Metric("Balance", 0, null, "warm")',
    'history = Records([{id:1,title:"First",value:0,image:null}], $id)',
    'chart = Chart("donut", [{label:"One",value:2}])',
    'table = Table([], null, "Nothing here")',
  ].join('\n')
  const html = renderToStaticMarkup(createElement(Renderer, { library, response }))
  assert.match(html, /pa-metric warm/)
  assert.match(html, /First/)
  assert.match(html, /pa-donut/)
  assert.match(html, /100%/)
  assert.match(html, /Nothing here/)
})

test('donut legends show shares and amounts and tolerate a zero total', () => {
  const response =
    'root = App([Chart("donut", [{label:"A",value:1},{label:"B",value:3}]), Chart("donut", [{label:"C",value:0}])])'
  const html = renderToStaticMarkup(createElement(Renderer, { library, response }))
  assert.match(html, /25%<\/small><strong>1</)
  assert.match(html, /75%<\/small><strong>3</)
  assert.match(html, /0%<\/small><strong>0</)
  assert.doesNotMatch(html, /NaN|Infinity/)
})
