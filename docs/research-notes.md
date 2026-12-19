# Research notes: what makes a dating profile photo work

Raw notes and sources behind the scoring in `server/scoring.ts`. These are working notes gathered with AI search, not the submission write-up. Most figures below come from news coverage of company data, not from the original reports, so open the source before quoting a number.

## What the sources say

| Finding | Source | Strength |
|---|---|---|
| Sunglasses lower likeability (about −0.36 on a −5 to +5 scale); blocked eyes hurt the first impression | Photofeeler, 800 photos, 60,000+ ratings, via [MarketingProfs](https://marketingprofs.com/charts/2015/27361/the-keys-to-an-effective-profile-photo) | Company data, secondary summary |
| Sunglasses cut the chance of a like by about 41%; selfies about 40% fewer likes; candid photos about 15% more; heavy face filters far fewer | Hinge Profile Picture Report (2017), via [Business Insider](https://www.businessinsider.in/the-most-effective-way-to-smile-in-dating-app-photos-varies-by-gender-here-are-5-tips-on-what-photos-to-pick/articleshow/58285023.cms) and [Bustle](https://www.bustle.com/p/how-to-take-the-perfect-picture-for-your-dating-profile-52241) | Company data, secondary; outlets report the figures differently |
| Facing the camera: about +20% right swipes. Smiling: about +14%. Glasses or sunglasses: about −15%. Hats: about −12% | Tinder analysis of about 12,000 photos, via [BuzzFeed News](https://www.buzzfeednews.com/article/alexkantrowitz/cracking-the-tinder-code-love-in-the-age-of-algorithms), [Bustle](https://www.bustle.com/articles/190991-how-to-get-more-right-swipes-on-tinder-according-to-tinder-sociologist-dr-jess-carbino), [Refinery29](https://www.refinery29.com/en-ca/how-to-get-more-right-swipes-on-tinder-dating-profile) | Company data, secondary |
| Smiling and eye contact are disputed: OkCupid (2010, about 7,000 photos) said men did better not smiling and looking away; Photofeeler re-ran it and found the opposite | [OkCupid, "The 4 Big Myths of Profile Pictures" (archive)](https://gwern.net/doc/psychology/okcupid/the4bigmythsofprofilepictures.html); [Photofeeler reply](https://blog.photofeeler.com/?p=1904); [Photofeeler on smiles](https://blog.photofeeler.com/the-science-of-smiles/) | Two company studies that disagree |
| Blurry or obscured profile photos are swiped away as untrustworthy; richer, clearer photos predict better dating outcomes | Dai and Xia (2025), [Frontiers in Communication](https://www.frontiersin.org/articles/10.3389/fcomm.2025.1572179/full), 389 adults; cites Pruchniewska (2020) and Van der Zanden et al. (2020) | Peer-reviewed; outcomes are ratings, not real matches |
| 34% of app users swipe left on poor-quality photos | Skylum / YouGov survey, via [Digital Camera World](https://www.digitalcameraworld.com/amp/news/34-of-online-daters-swipe-left-if-you-have-poor-quality-photos) | Survey paid for by a photo-software company |
| Group photos are a red flag for about a third of users | Survey, via [DatingNews](https://www.datingnews.com/apps-and-sites/study-red-flag-dating-profile-pics-kill-matches-harm-engagement/) | Survey |
| Filtered photos: rated more attractive but less trustworthy in two experiments; a third found no trust effect | Würzburg (2023), via [PsyPost](https://www.psypost.org/beauty-filters-boost-mens-attractiveness-but-dent-their-trustworthiness-in-online-dating-profiles); McGloin and Denes (2017), via [PsyPost](https://www.psypost.org/men-view-beautified-women-dating-sites-less-trustworthy-study-finds/); [PsyPost on filter strength](https://www.psypost.org/new-study-reveals-how-photo-filters-influence-likability-on-dating-apps/) | Peer-reviewed, small, mixed |

## How each finding maps to a rule

| Rule in the code | Why | Evidence |
|---|---|---|
| Face visibility is the largest factor (25%); head angle is part of it | Being seen clearly and facing the camera is the most consistent finding | Tinder (+20% facing camera); blurry or hidden faces read as untrustworthy (Dai and Xia) |
| Sunglasses and covered face are hard stops (cap 5), not small penalties | The effect is large and agreed across sources | Photofeeler, Hinge, Tinder |
| Group photo is a hard stop (cap 4) | The viewer cannot tell who the profile belongs to | Survey evidence only; mostly a common-sense rule |
| Lighting 15% and sharpness 15% | Poor technical quality loses swipes and trust | Dai and Xia; Skylum survey. No source separates dark from blurry, so the split is a judgment |
| Expression is 15%, a neutral face keeps 60% of its points and is never called a weakness | The smile evidence conflicts, so it cannot carry a big penalty | OkCupid against Photofeeler |
| Authenticity is 10% and label estimates never block a photo | Filter evidence is mixed, and the label model is a guess | Würzburg, McGloin and Denes, the filter-strength study |
| Mirror and car selfies cost a little | Selfies get fewer likes; candid photos get more | Hinge |
| Framing 10% and background 10% | Little direct evidence; these follow general photo practice | Weakest part of the scoring |

## Where the app goes against the data on purpose

- **Clear glasses.** Tinder's figure covers prescription glasses as well as sunglasses. The app only stops on dark sunglasses that hide the eyes. Marking down someone for needing glasses would be unfair.
- **Hats and head coverings.** Tinder reports fewer swipes with hats. The app has no hat rule, because that would mark down religious and cultural head coverings.
- **Smile by gender.** Photofeeler and Hinge both report that the best smile differs for men and women. The app does not know or guess gender, so one rule applies to everyone.
- **Looks.** Every one of these studies measures attraction to the person as well as the photo. The app takes only the parts about the photo itself.

## Honest limits

- The exact weights are judgment. The sources support which factors matter and roughly in what order, not the numbers 25, 15 and 10.
- Almost all the data is from US and European users of other apps, 2010 to 2025. None of it is about DatePe or Indian users.
- Most company figures were not found in their original reports.
