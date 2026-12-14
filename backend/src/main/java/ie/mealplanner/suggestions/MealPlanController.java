package ie.mealplanner.suggestions;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MealPlanController {
    private final MealPlanService service;

    public MealPlanController(MealPlanService service) {
        this.service = service;
    }

    @PostMapping("/api/v1/meal-plan")
    public MealPlanResponse buildPlan(@RequestBody MealPlanRequest request) {
        return service.buildPlan(request);
    }
}
