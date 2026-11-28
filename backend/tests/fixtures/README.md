# Test fixtures

## `bank_marketing_sample.csv`

A 2,000-row stratified sample (random seed 7, 11.25% "yes") of
`bank-additional-full.csv` from the **Bank Marketing** dataset:

> Moro, S., Rita, P., & Cortez, P. (2014). Bank Marketing [Dataset].
> UCI Machine Learning Repository. https://doi.org/10.24432/C5K306

Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The rows are unchanged; only the sampling is ours.

It is used in `tests/test_real_data.py` because its problems are documented by
the dataset's authors, not invented by us:

- `duration` is only known after the call and determines the outcome. The
  authors say to drop it for a realistic model. It raises cross-validated ROC
  AUC on the full dataset from about 0.80 to 0.95.
- Several categorical columns record missing values as the string `"unknown"`.
- `pdays` uses `999` to mean "not previously contacted" (about 96% of rows).
- The target is imbalanced (about 11% "yes").
