# Meal Planner: voice and messaging

## Positioning

For people who want to cook without spending ages deciding what to make, Meal Planner helps turn their tastes and available cooking time into meal ideas, then turns their chosen recipe into a shopping list.

**Primary value proposition:** Choose what to cook. Know what to buy.

**Logo tagline:** Make mealtimes yours.

**Hero eyebrow:** WHAT’S ON YOUR MENU?

**Lead headline:** Good food, less fuss.

**Supporting copy:** Recipes for your appetite. Ingredients for your basket.

This describes the existing product. It makes no claims about nutrition accuracy, guaranteed savings, personalized photography, automatic checkout, or a weekly calendar.

## Voice

Warm and capable, like a friend who enjoys cooking and knows how to get a meal on the table. Use wit in a headline, then explain the next step plainly. Make the food appealing without calling every recipe delicious, fresh, or perfect.

- Lead with the task or benefit: choosing a meal, adjusting servings, shopping for missing ingredients.
- Use short sentences, contractions, sentence case, and everyday words. Prefer “choices” to “parameters” and “store products” to “reviewed catalog”.
- Keep personality in marketing and supportive tips. Keep labels, buttons, errors, and confirmations practical.
- Name the outcome of an action: “Create shopping list”. Explain destructive consequences before confirmation.
- Distinguish AI-created recipes from sample recipes. Retain the AI-generated recipe disclosure.
- State what failed, give a useful next step, and explain what is preserved. Avoid blame and cheerful error messages.
- Respect dietary choices. Suggest another cuisine or more cooking time when no recipes match, rather than nudging someone to abandon their diet.
- Describe ingredient exclusions as recipe choices, without implying an allergy-safety guarantee.
- Use singular and plural correctly in counts. Don’t imply products were purchased when they were only sent to a cart helper.
- Reserve device-storage claims for the actual browser state; storage warnings describe session-only storage when needed.

Avoid “a little…”, “fresh inspiration”, “kitchen companion”, “a world of possibilities”, “your everyday, made easier”, and repeated decorative cooking metaphors.

## Headline options considered

| Option | Decision |
| --- | --- |
| Good food, less fuss. | Selected: concise, warm, and focused on the benefit of easier meal decisions and shopping. |
| Less deciding. More good food. | Earlier option; replaced with the shorter selected headline. |
| Your next meal, sorted. | Clear and concise, but less distinctive about why the product matters. |
| Dinner, decided. | Memorable, but narrows a product that supports other meals. |

## Audit and changes

| Area | Weakness | Applied direction |
| --- | --- | --- |
| Home hero | “A little inspiration” and “a little planning” repeat the same vague promise. | A single benefit-led headline supported by the recipe-to-list workflow. |
| Brand and navigation | Companion language and repeated “fresh” claims occupy space without guiding. | “Make mealtimes yours.” in sentence case beneath the logo; retain clear navigation labels. |
| Preferences | “A world of delicious possibilities” doesn’t tell users what matters. | Explain taste and cooking time; make ingredient exclusions concrete. |
| Discovery | “Live generation” exposes an implementation term; playful loading copy obscures progress. | “Create AI meal ideas”, “Browse sample recipes”, and explicit loading messages. |
| Recipe details | “Checklist” feels administrative; replacement consequences are vague. | “Shopping list”; state that replacement clears chosen products and “Have it” marks. |
| Groceries | A second “a little” headline repeats the hero; retailer instructions are dense. | “Shop for what’s missing.” Shorter product and cart instructions. |
| Empty and error states | Generic encouragement and technical catalog terminology. | Explain what happened, what to do next, and what remains unchanged. |
| Photography | “Inspiration” doesn’t clearly distinguish a decorative image from the dish. | No caption on the decorative home hero; retain illustrative-photo labels on recipe imagery. |
| Counts and storage | Singular counts read as plural; static saved-state copy can contradict storage errors. | Correct count wording and session-only labels using existing state. |
| Browser metadata | Generic “shopping assistant” label. | The same concrete benefit as the in-app introduction. |

Keep effective copy such as “Meal ideas”, “Groceries”, “Cuisine”, “Servings”, “Have it”, “View recipe”, “Ingredients”, “Instructions”, and “Cancel”.

## Scope

This pass changes frontend copy and existing test text queries. It preserves layout, styling, routes, APIs, persistence, recipe quantities, and shopping behavior. The existing app has no dedicated calendar or pantry screen; the relevant pantry action is “Have it” in the shopping list.

Recipe names, descriptions, instructions, option labels, response messages, and extension-provided rejection reasons remain data supplied by existing services. They are displayed as returned. This pass does not rewrite recipe content, change generation prompts, or modify the backend or browser extension.

## Content density

Use “Pick a dish. We’ll help you shop.” in the meal-discovery empty state. Keep that message in one place. The shell carries navigation and the clear-data action, without promotional topbar text, a sidebar sales message, or routine storage copy. Show storage notices only when there is an actual storage issue. The empty state keeps the short workflow and removes the cupboard tip.
