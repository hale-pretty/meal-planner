# Warm & Delicious UI

The existing React, TypeScript, and Tailwind frontend uses semantic palette tokens in `src/index.css`, plus shared icons, badges, inspiration photography, and an accessible modal. The presentation preserves the existing routes, API clients, preferences, recipe scaling, storage, grocery matching, and Dunnes cart bridge.

## Layout

- Desktop: persistent kitchen navigation; a photo-led introduction; preferences beside meal results.
- Tablet: stacked preferences and results, with a two-column recipe grid where space permits.
- Mobile: compact top navigation, stacked recipe details, large inputs and actions. Input text is at least 16px to avoid automatic input zoom on iOS.
- Visible focus indicators, a skip link, reduced-motion support, status announcements, and keyboard-contained confirmation dialogs.

## Photography and typography

Photography is stored locally in `public/images/`, so rendering it does not depend on a third-party image service. Images are labeled as kitchen or serving inspiration, since recipe responses do not include dish photography. They do not represent generated recipes.

Source image URLs:

- https://images.unsplash.com/photo-1512621776951-a57141f2eefd
- https://images.unsplash.com/photo-1473093226795-af9932fe5856
- https://images.unsplash.com/photo-1547592180-85f173990554

DM Sans is loaded from Google Fonts with `display=swap` and a sans-serif fallback. No new JavaScript dependencies are required.

## Validation

Run `npm test`, `npm run build`, and `npm run lint` in `frontend/`. Browser review can use intercepted API responses to inspect presentation without invoking live AI generation or shopping integrations.
