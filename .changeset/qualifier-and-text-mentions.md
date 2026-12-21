---
'@gram-convert/import-core': minor
'@gram-convert/import-text': minor
'@gram-convert/wordpress': minor
---

The faithfulness check has two new blocking codes, and the generator links fewer wrong mentions.

- `qualifier-contradicts-name` (#54): a mention that shortens its ingredient's name ("sucre" of
  "sucre en poudre") must not sit next to a word naming another kind of it ("le sucre glace").
  The generator no longer links such a mention, and the check reports one that is linked. The
  rule is `contradictingQualifier` (import-core), on the language pack's new `varietyWord`.
- `mention-contradicts-list` (#76): a step mention left as text whose stated quantity
  contradicts every list line naming it (a larger amount, another unit) is reported, with the
  same `contradictingQuantity` rule as on usages. Which quantity is right is not guessed.

Before 1.0.0 this is a minor bump: `FaithfulnessErrorCode` and `LanguageVocabulary` gain members.
