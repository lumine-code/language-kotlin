const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fixtures = require("../../spec/fixtures/symbols.json");

describe("language-kotlin buffer symbol queries", () => {
  let grammars;
  let editor;

  beforeEach(async () => {
    const pack = await lumine.packages.activatePackage(path.resolve(__dirname, "../.."));
    grammars = pack.grammars;
  });

  afterEach(() => editor?.destroy());

  async function captures(scopeName, text) {
    const grammar = grammars.find((candidate) => candidate.scopeName === scopeName);
    assert.notEqual(grammar, undefined);
    editor = await lumine.workspace.open();
    editor.setGrammar(grammar);
    editor.setText(text);
    assert.equal(editor.getPath(), undefined);
    assert.equal(await editor.whenGrammarSettled(), true);
    const groups = await editor.getGrammarQueryCaptureGroups("tagsQuery");
    if (fixtures[scopeName]?.noSymbols) {
      assert.equal(editor.hasGrammarQuery("tagsQuery"), false);
      assert.deepEqual(groups, []);
      return [];
    }
    const scopes = fixtures[scopeName]?.injectedScopes ?? [scopeName];
    const matching = groups.filter(({ grammar }) => scopes.includes(grammar.scopeName));
    assert.equal(matching.length, scopes.length);
    return matching.flatMap(({ captures }) => captures);
  }

  function expectSymbol(result, symbol) {
    const candidates = result
      .filter(
        (capture) =>
          capture.name === "name" && capture.node.text === (symbol.captureText ?? symbol.name),
      )
      .map((capture) => ({
        capture,
        definition: result.find(
          (candidate) =>
            candidate.name === `definition.${symbol.tag}` &&
            candidate.node.range.containsRange(capture.node.range),
        ),
      }))
      .filter(
        ({ capture, definition }) =>
          definition || capture.setProperties?.["symbol.tag"] === symbol.tag,
      );
    assert.ok(candidates.length > 0, `${symbol.name} (${symbol.tag})`);
    for (const { capture, definition } of candidates) {
      assert.equal(capture.node.range.isEmpty(), false);
      if (definition) {
        assert.equal(definition.node.range.isEmpty(), false);
        assert.ok(definition.node.startPosition.row <= capture.node.startPosition.row);
      }
    }
  }

  for (const [scopeName, fixture] of Object.entries(fixtures)) {
    it(`finds useful ${scopeName} declarations without calls, comments or arguments`, async () => {
      const result = await captures(scopeName, fixture.text);
      for (const symbol of fixture.symbols) expectSymbol(result, symbol);
      const names = result
        .filter((capture) => capture.name === "name")
        .map(({ node }) => node.text);
      for (const absent of fixture.absent ?? []) assert.ok(!names.includes(absent));
    });

    if (fixture.noSymbols) continue;

    it(`updates ${scopeName} symbols and positions in an unsaved buffer`, async () => {
      const result = await captures(scopeName, fixture.text);
      const symbol = fixture.symbols[0];
      const original = result.find(
        (capture) =>
          capture.name === "name" && capture.node.text === (symbol.captureText ?? symbol.name),
      );
      const before = { ...original.node.startPosition };
      const renamed = `${symbol.name}Updated`;
      editor.setText(`\n${fixture.text.split(symbol.name).join(renamed)}`);
      assert.equal(await editor.whenGrammarSettled(), true);
      const groups = await editor.getGrammarQueryCaptureGroups("tagsQuery");
      const scopes = fixture.injectedScopes ?? [scopeName];
      const current = groups
        .filter(({ grammar }) => scopes.includes(grammar.scopeName))
        .flatMap(({ captures }) => captures);
      const renamedSymbol = {
        ...symbol,
        name: renamed,
        captureText: symbol.captureText?.split(symbol.name).join(renamed),
      };
      expectSymbol(current, renamedSymbol);
      const next = current.find(
        (capture) =>
          capture.name === "name" && capture.node.text === (renamedSymbol.captureText ?? renamed),
      );
      assert.equal(next.node.startPosition.row, before.row + 1);
      assert.equal(next.node.startPosition.column, before.column);
      assert.equal(
        current.some(
          (capture) =>
            capture.name === "name" && capture.node.text === (symbol.captureText ?? symbol.name),
        ),
        false,
      );
    });
  }
});
