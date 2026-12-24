# Launch and growth

Targets here are goals to test, not predictions.

## Before anyone is invited

- [ ] Live prices checked by hand, on the stores' own pages, for 50 products. At least 48 exact matches are truly the same product. *So far we've only read the listing titles of about 40*
- [ ] A Shopify token in place, for the higher limits
- [ ] Shopify's answer on permitted use
- [ ] At least one large retailer feed approved
- [ ] A lawyer has reviewed the privacy policy, terms, affiliate disclosure and Ghost Verify wording for Canada
- [ ] Email, push and a Stripe payment tested end to end
- [ ] Someone outside the project has completed scan, search and watch without help

## Stages

| Stage | People | Goal | Move on when |
|---|---|---|---|
| Private test | 20 to 30 | Find wrong matches and confusing screens | No wrong exact match in a week |
| Closed beta | 300 from the waitlist | Do people come back? | 20% of people with a watch return in week 4 |
| Open beta | Anyone in Canada | Can we find people cheaply? | One channel brings steady sign-ups |
| Launch | Canada | Plus and affiliate income | Income per user covers running cost per user |

Avoid a November launch for the first release. Black Friday is the best moment for the product and the worst time to find a data problem. Aim to be stable by October.

## Growth

1. **Shared price reports.** Each product page can be shared with a preview image. The image shows the verdict and date but no price, because prices change after a link is posted. **Built.**
2. **Referrals.** Both people get 5 extra tracked products, up to 25. **Built.**
3. **Waitlist** on the landing page. **Built.**
4. **Explaining fake discounts.** Short posts showing how a "was" price is checked, using products with real evidence. Get legal review before naming a store.
5. **Product pages in search.** They're currently kept out of the index because prices are short-lived and sources limit redistribution. Revisit once a feed allows it.

## Measure

| Question | Number |
|---|---|
| Did it help the first time? | People whose first search led to a store visit, watch or saved item |
| Is it trusted? | Beta interviews, and wrong matches reported to support. There's no in-app rating yet |
| Do they return? | Week 4 return among people with a watch |
| Does it pay? | Plus starts, commission per visit to a store, AI cost per user |

Events are recorded in our own database without third-party trackers.

## If something goes wrong

- **Wrong price or match.** Turn off the source with its environment variable, correct it, and tell anyone who was alerted.
- **A source ends access.** Results say which source is down. Watches pause and nothing is guessed.
- **A retailer objects to a verdict.** Send the evidence, correct any error within a day, and keep the method public.
