package ie.mealplanner.suggestions;

import ie.mealplanner.suggestions.live.GenerationFailure;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(MealSuggestionsController.class)
class GenerationFailureResponseTest {
    @Autowired MockMvc mvc;
    @MockitoBean MealSuggestionsService service;

    @ParameterizedTest @EnumSource(GenerationFailure.Category.class)
    void returnsSafeGenerationErrors(GenerationFailure.Category category) throws Exception {
        when(service.suggest(any(), any(), any())).thenThrow(new GenerationFailure(category));
        String body = mvc.perform(post("/api/v1/meal-suggestions").contentType("application/json").content("{}"))
                .andExpect(status().is(category.status)).andExpect(jsonPath("$.code").value(category.code))
                .andExpect(jsonPath("$.requestId").exists()).andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("GenerationFailure", "provider", "Exception");
    }
}
