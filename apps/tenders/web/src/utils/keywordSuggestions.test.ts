import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestedTerms } from './keywordSuggestions';

test('as palavras sugeridas saem dos CNAEs da empresa, sem repetir', () => {
  assert.deepEqual(suggestedTerms({
    mainCnae: { code: '4751201', description: 'Comércio varejista especializado de equipamentos e suprimentos de informática' },
    secondaryCnaes: [
      { code: '6204000', description: 'Consultoria em tecnologia da informação' },
      { code: '6204001', description: 'Consultoria em tecnologia da informação' },
    ],
  }), ['equipamentos', 'suprimentos de informática', 'consultoria em tecnologia da informação']);
  assert.deepEqual(suggestedTerms({ mainCnae: null, secondaryCnaes: [] }), []);
});
