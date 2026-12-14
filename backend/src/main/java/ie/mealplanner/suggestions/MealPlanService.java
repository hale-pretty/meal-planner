package ie.mealplanner.suggestions;

import ie.mealplanner.api.FieldError;
import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.preferences.Cuisine;
import ie.mealplanner.preferences.InvalidPreferencesException;
import ie.mealplanner.preferences.PreferenceRequest;
import ie.mealplanner.preferences.PreferenceValidator;
import ie.mealplanner.suggestions.SampleRecipeLibrary.CuratedRecipe;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * Builds a curated multi-day meal plan using greedy ingredient-overlap and cuisine-variety scoring
 * so shared ingredients consolidate cleanly on the weekly shopping list.
 */
@Service
public class MealPlanService {
    private static final int DEFAULT_DAYS = 3;
    private static final int DEFAULT_MEALS_PER_DAY = 2;
    private static final int MAX_ALTERNATIVES = 18;

    private final SampleRecipeLibrary library;
    private final CatalogLibrary catalog;
    private final PreferenceValidator validator;

    public MealPlanService(SampleRecipeLibrary library, CatalogLibrary catalog, PreferenceValidator validator) {
        this.library = library;
        this.catalog = catalog;
        this.validator = validator;
    }

    public MealPlanResponse buildPlan(MealPlanRequest request) {
        if (request == null) {
            throw new InvalidPreferencesException(List.of(new FieldError("preferences", "Provide preferences")));
        }
        PreferenceRequest prefs = validator.validate(request.toPreferenceRequest());
        int days = request.days() == null ? DEFAULT_DAYS : request.days();
        int mealsPerDay = request.mealsPerDay() == null ? DEFAULT_MEALS_PER_DAY : request.mealsPerDay();

        List<FieldError> errors = new ArrayList<>();
        if (days < 1 || days > 7) {
            errors.add(new FieldError("days", "Choose between 1 and 7 days"));
        }
        if (mealsPerDay < 1 || mealsPerDay > 3) {
            errors.add(new FieldError("mealsPerDay", "Choose between 1 and 3 meals per day"));
        }
        if (!errors.isEmpty()) {
            throw new InvalidPreferencesException(errors);
        }

        Set<String> allowedCuisines = resolveAllowedCuisines(request, prefs);

        List<CuratedRecipe> eligible = library.curated().stream()
                .filter(r -> r.ingredients().stream().allMatch(i -> {
                    Ingredient canonical = catalog.ingredient(i.code());
                    return !prefs.excludedIngredientCodes().contains(i.code())
                            && canonical != null
                            && canonical.permits(prefs.diet());
                }))
                .filter(r -> allowedCuisines.isEmpty() || allowedCuisines.contains(r.cuisine()))
                .filter(r -> prefs.maxCookingTimeMinutes() == 0 || r.cookingTimeMinutes() <= prefs.maxCookingTimeMinutes())
                .toList();

        if (eligible.isEmpty()) {
            return new MealPlanResponse(
                    "sample",
                    "No curated recipes match these choices. Try allowing more cooking time or broadening cuisine/diet filters.",
                    days,
                    mealsPerDay,
                    List.of(),
                    List.of());
        }

        Map<String, Integer> ingredientPoolFreq = new HashMap<>();
        for (CuratedRecipe recipe : eligible) {
            for (MealSuggestionsResponse.Ingredient ing : recipe.ingredients()) {
                ingredientPoolFreq.merge(ing.code(), 1, Integer::sum);
            }
        }

        List<String> dailyMealTypes = mealTypesFor(mealsPerDay);
        List<MealPlanResponse.Slot> slots = new ArrayList<>(days * mealsPerDay);
        Set<String> usedIngredients = new HashSet<>();
        Map<String, Integer> recipeUseCounts = new HashMap<>();
        Map<String, Integer> cuisineCounts = new HashMap<>();
        String previousCuisine = null;

        for (int day = 1; day <= days; day++) {
            Set<String> sameDayCuisines = new HashSet<>();
            for (String mealType : dailyMealTypes) {
                List<CuratedRecipe> slotPool = eligible.stream()
                        .filter(r -> r.mealTypes().contains(mealType))
                        .toList();
                if (slotPool.isEmpty() && "breakfast".equals(mealType)) {
                    slotPool = eligible.stream()
                            .filter(r -> r.mealTypes().contains("lunch"))
                            .toList();
                }
                if (slotPool.isEmpty()) {
                    slotPool = eligible;
                }

                CuratedRecipe picked = pickBestCandidate(
                        slotPool,
                        usedIngredients,
                        recipeUseCounts,
                        cuisineCounts,
                        sameDayCuisines,
                        previousCuisine,
                        ingredientPoolFreq);

                slots.add(new MealPlanResponse.Slot(day, mealType, picked.toRecipe(mealType)));
                picked.ingredients().forEach(i -> usedIngredients.add(i.code()));
                recipeUseCounts.merge(picked.code(), 1, Integer::sum);
                cuisineCounts.merge(picked.cuisine(), 1, Integer::sum);
                sameDayCuisines.add(picked.cuisine());
                previousCuisine = picked.cuisine();
            }
        }

        List<MealSuggestionsResponse.Recipe> alternatives = eligible.stream()
                .filter(r -> !recipeUseCounts.containsKey(r.code()))
                .sorted(Comparator
                        .<CuratedRecipe>comparingDouble(r -> overlapRatio(r, usedIngredients))
                        .reversed()
                        .thenComparing(CuratedRecipe::code))
                .limit(MAX_ALTERNATIVES)
                .map(CuratedRecipe::toDefaultRecipe)
                .toList();

        String message = String.format(
                "Planned %d meals across %d %s, prioritizing shared ingredients to minimize waste.",
                slots.size(),
                days,
                days == 1 ? "day" : "days");
        return new MealPlanResponse("sample", message, days, mealsPerDay, slots, alternatives);
    }

    private static CuratedRecipe pickBestCandidate(
            List<CuratedRecipe> pool,
            Set<String> usedIngredients,
            Map<String, Integer> recipeUseCounts,
            Map<String, Integer> cuisineCounts,
            Set<String> sameDayCuisines,
            String previousCuisine,
            Map<String, Integer> ingredientPoolFreq) {
        return pool.stream()
                .max(Comparator
                        .<CuratedRecipe>comparingDouble(r -> scoreCandidate(
                                r, usedIngredients, recipeUseCounts, cuisineCounts,
                                sameDayCuisines, previousCuisine, ingredientPoolFreq))
                        .thenComparing(CuratedRecipe::code, Comparator.reverseOrder()))
                .orElseThrow();
    }

    private static double scoreCandidate(
            CuratedRecipe candidate,
            Set<String> usedIngredients,
            Map<String, Integer> recipeUseCounts,
            Map<String, Integer> cuisineCounts,
            Set<String> sameDayCuisines,
            String previousCuisine,
            Map<String, Integer> ingredientPoolFreq) {
        double score = 0.0;
        if (usedIngredients.isEmpty()) {
            // Cold start: pick a hub recipe whose ingredients appear widely in the eligible pool.
            double avgFreq = candidate.ingredients().stream()
                    .mapToInt(i -> ingredientPoolFreq.getOrDefault(i.code(), 1))
                    .average()
                    .orElse(0.0);
            score += avgFreq;
        } else {
            score += 10.0 * overlapRatio(candidate, usedIngredients);
        }

        int uses = recipeUseCounts.getOrDefault(candidate.code(), 0);
        if (uses > 0) {
            score -= 1000.0 * uses;
        }
        if (sameDayCuisines.contains(candidate.cuisine())) {
            score -= 6.0;
        }
        if (candidate.cuisine().equals(previousCuisine)) {
            score -= 3.0;
        }
        score -= 2.0 * cuisineCounts.getOrDefault(candidate.cuisine(), 0);
        return score;
    }

    private static double overlapRatio(CuratedRecipe recipe, Set<String> usedIngredients) {
        if (recipe.ingredients().isEmpty() || usedIngredients.isEmpty()) {
            return 0.0;
        }
        long shared = recipe.ingredients().stream()
                .filter(i -> usedIngredients.contains(i.code()))
                .count();
        return (double) shared / recipe.ingredients().size();
    }

    private static Set<String> resolveAllowedCuisines(MealPlanRequest request, PreferenceRequest prefs) {
        if (request.cuisines() != null && !request.cuisines().isEmpty()) {
            Set<String> codes = new HashSet<>();
            for (Cuisine c : request.cuisines()) {
                if (c == Cuisine.ANY) {
                    return Set.of();
                }
                if (c != null) {
                    codes.add(c.code());
                }
            }
            return codes;
        }
        return prefs.cuisine() == Cuisine.ANY ? Set.of() : Set.of(prefs.cuisine().code());
    }

    private static List<String> mealTypesFor(int mealsPerDay) {
        return switch (mealsPerDay) {
            case 1 -> List.of("dinner");
            case 2 -> List.of("lunch", "dinner");
            case 3 -> List.of("breakfast", "lunch", "dinner");
            default -> throw new IllegalArgumentException("Unsupported mealsPerDay: " + mealsPerDay);
        };
    }
}
