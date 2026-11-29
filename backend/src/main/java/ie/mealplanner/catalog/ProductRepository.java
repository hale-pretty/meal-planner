package ie.mealplanner.catalog;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.lang.Nullable;

public interface ProductRepository extends JpaRepository<Product, Long> {
    @Query("select distinct p.ingredient.code from Product p where p.shoppingActive = true")
    java.util.Set<String> findCoveredIngredientCodes();

    @Query("""
            select p from Product p
            join fetch p.retailer r
            where p.shoppingActive = true AND p.ingredient.code = :ingredientCode
              and (:retailerCode is null or r.code = :retailerCode)
            order by r.code, p.id
            """)
    List<Product> findMatches(@Param("ingredientCode") String ingredientCode,
                             @Nullable @Param("retailerCode") String retailerCode);
}
