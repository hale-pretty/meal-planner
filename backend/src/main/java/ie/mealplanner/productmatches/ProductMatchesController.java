package ie.mealplanner.productmatches;

import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ProductMatchesController {
    private final ProductMatchesService service;

    public ProductMatchesController(ProductMatchesService service) { this.service = service; }

    @PostMapping(value = "/api/v1/product-matches", consumes = "application/json", produces = "application/json")
    public ProductMatchesResponse matches(@Valid @RequestBody ProductMatchesRequest request) {
        return service.matches(request);
    }
}
