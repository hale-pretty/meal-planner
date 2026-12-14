package ie.mealplanner.suggestions;

import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.HashSet;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class MealPlanEndpointTest {
    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper mapper;

    @Test
    void buildsUniqueMultiDayPlanWithOverlapScoring() throws Exception {
        String body = """
                {
                  "cuisine": "any",
                  "servings": 2,
                  "maxCookingTimeMinutes": 45,
                  "diet": "none",
                  "excludedIngredientCodes": [],
                  "days": 3,
                  "mealsPerDay": 2
                }
                """;
        String json = mockMvc.perform(post("/api/v1/meal-plan")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days").value(3))
                .andExpect(jsonPath("$.mealsPerDay").value(2))
                .andExpect(jsonPath("$.slots", hasSize(6)))
                .andExpect(jsonPath("$.slots[0].day").value(1))
                .andExpect(jsonPath("$.slots[0].mealType").value("lunch"))
                .andExpect(jsonPath("$.slots[1].mealType").value("dinner"))
                .andReturn()
                .getResponse()
                .getContentAsString();

        JsonNode root = mapper.readTree(json);
        Set<String> codes = new HashSet<>();
        for (JsonNode slot : root.required("slots")) {
            codes.add(slot.required("recipe").required("code").asText());
        }
        assertEquals(6, codes.size(), "3x2 plan should use 6 distinct recipes");
    }

    @Test
    void handlesSixDayThreeMealPlanEvenWithSmallBreakfastPool() throws Exception {
        String body = """
                {
                  "cuisine": "any",
                  "servings": 2,
                  "maxCookingTimeMinutes": 0,
                  "diet": "none",
                  "excludedIngredientCodes": [],
                  "days": 6,
                  "mealsPerDay": 3
                }
                """;
        mockMvc.perform(post("/api/v1/meal-plan")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days").value(6))
                .andExpect(jsonPath("$.mealsPerDay").value(3))
                .andExpect(jsonPath("$.slots", hasSize(18)))
                .andExpect(jsonPath("$.slots[0].mealType").value("breakfast"))
                .andExpect(jsonPath("$.slots[1].mealType").value("lunch"))
                .andExpect(jsonPath("$.slots[2].mealType").value("dinner"));
    }

    @Test
    void rejectsOutOfRangeDaysOrMealsPerDay() throws Exception {
        String body = """
                {
                  "cuisine": "any",
                  "servings": 2,
                  "maxCookingTimeMinutes": 30,
                  "diet": "none",
                  "excludedIngredientCodes": [],
                  "days": 8,
                  "mealsPerDay": 4
                }
                """;
        mockMvc.perform(post("/api/v1/meal-plan")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("days"))
                .andExpect(jsonPath("$.fieldErrors[1].field").value("mealsPerDay"));
    }

    @Test
    void filtersByMultipleSelectedCuisines() throws Exception {
        String body = """
                {
                  "cuisine": "any",
                  "cuisines": ["italian", "chinese"],
                  "servings": 2,
                  "maxCookingTimeMinutes": 0,
                  "diet": "none",
                  "excludedIngredientCodes": [],
                  "days": 2,
                  "mealsPerDay": 2
                }
                """;
        String json = mockMvc.perform(post("/api/v1/meal-plan")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.slots", hasSize(4)))
                .andReturn()
                .getResponse()
                .getContentAsString();

        JsonNode root = mapper.readTree(json);
        Set<String> allowed = Set.of("italian", "chinese");
        for (JsonNode slot : root.required("slots")) {
            String cuisine = slot.required("recipe").required("cuisine").asText();
            assertEquals(true, allowed.contains(cuisine), "Unexpected cuisine: " + cuisine);
        }
    }
}
