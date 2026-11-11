package ie.mealplanner.catalog;

import java.util.Optional;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

public interface IngredientRepository extends JpaRepository<Ingredient, Long> {
    Optional<Ingredient> findByCode(String code);

    @Transactional(readOnly = true)
    List<Ingredient> findAllByOrderByNameAscCodeAsc();

    List<Ingredient> findAllByCodeIn(java.util.Collection<String> codes);
}
