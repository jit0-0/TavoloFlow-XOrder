using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using TavoloFlow.Api.Data;

#nullable disable

namespace TavoloFlow.Api.Data.Migrations;

[DbContext(typeof(ApplicationDbContext))]
[Migration("20261231100000_AddNepalLocaleSupport")]
public sealed class AddNepalLocaleSupport : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropCheckConstraint(
            name: "ck_restaurant_default_language",
            table: "restaurants");
        migrationBuilder.AddCheckConstraint(
            name: "ck_restaurant_default_language",
            table: "restaurants",
            sql: "default_language IN ('zh', 'it', 'en', 'ne')");

        migrationBuilder.DropCheckConstraint(
            name: "ck_restaurant_currency",
            table: "restaurants");
        migrationBuilder.AddCheckConstraint(
            name: "ck_restaurant_currency",
            table: "restaurants",
            sql: "currency_code IN ('EUR', 'NPR')");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropCheckConstraint(
            name: "ck_restaurant_currency",
            table: "restaurants");
        migrationBuilder.AddCheckConstraint(
            name: "ck_restaurant_currency",
            table: "restaurants",
            sql: "currency_code = 'EUR'");

        migrationBuilder.DropCheckConstraint(
            name: "ck_restaurant_default_language",
            table: "restaurants");
        migrationBuilder.AddCheckConstraint(
            name: "ck_restaurant_default_language",
            table: "restaurants",
            sql: "default_language IN ('zh', 'it', 'en')");
    }
}
