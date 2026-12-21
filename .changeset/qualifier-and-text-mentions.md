---
'@gram-convert/import-core': minor
'@gram-convert/import-text': minor
'@gram-convert/wordpress': minor
---

The faithfulness check has two new blocking codes, and the generator links fewer wrong mentions.

- `qualifier-contradicts-name` (#54): a mention that shortens a name stating a kind ("sucre" of
  "sucre en poudre") must not sit next to a word naming another kind ("le sucre glace"). A
  preparation state ("le beurre liquide") or a name stating no kind ("crème liquide") is never
  contradicted, nor is another name of the same kind (the pack's `sameVariety`: "le sucre
  semoule" may be the "sucre en poudre" listed).
  The generator no longer links such a mention, and the check reports one that is linked. The
  rule is `contradictingQualifier` (import-core), on the language pack's new `varietyWord`.
- `mention-contradicts-list` (#76): a step mention left as text stating demonstrably more than
  every list line naming it, in the same unit, is reported (`contradictedTextMentions`, on the
  `contradictingQuantity` rule), compared with every list line whose name holds the mention's
  head noun, not only the one owning its phrase; a line named exactly as the mention wins over
  one stating a kind the mention does not write ("150 g de sucre" is the "100 g de sucre"
  listed, not the "sucre glace"). A quantity in another unit cannot be compared: it is the
  generator's new non-blocking diagnostic `mention-quantity-uncompared`. Which quantity is right
  is never guessed.

Before 1.0.0 this is a minor bump: `FaithfulnessErrorCode` and `LanguageVocabulary` gain members.
