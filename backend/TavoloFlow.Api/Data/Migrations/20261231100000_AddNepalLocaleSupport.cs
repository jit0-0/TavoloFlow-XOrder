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
        migrationBuilder.AddColumn<string>(
            name: "name_ne",
            table: "menu_categories",
            type: "character varying(100)",
            maxLength: 100,
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "name_ne",
            table: "menu_items",
            type: "character varying(150)",
            maxLength: 150,
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "description_ne",
            table: "menu_items",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "name_ne",
            table: "menu_option_groups",
            type: "character varying(100)",
            maxLength: 100,
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "name_ne",
            table: "menu_options",
            type: "character varying(100)",
            maxLength: 100,
            nullable: true);

        migrationBuilder.DropCheckConstraint(
            name: "ck_category_has_name",
            table: "menu_categories");
        migrationBuilder.AddCheckConstraint(
            name: "ck_category_has_name",
            table: "menu_categories",
            sql: "concat(name_zh, name_it, name_en, name_ne) ~ '[^[:space:]]'");

        migrationBuilder.DropCheckConstraint(
            name: "ck_item_has_name",
            table: "menu_items");
        migrationBuilder.AddCheckConstraint(
            name: "ck_item_has_name",
            table: "menu_items",
            sql: "concat(name_zh, name_it, name_en, name_ne) ~ '[^[:space:]]'");

        migrationBuilder.DropCheckConstraint(
            name: "ck_option_group_has_name",
            table: "menu_option_groups");
        migrationBuilder.AddCheckConstraint(
            name: "ck_option_group_has_name",
            table: "menu_option_groups",
            sql: "concat(name_zh, name_it, name_en, name_ne) ~ '[^[:space:]]'");

        migrationBuilder.DropCheckConstraint(
            name: "ck_option_has_name",
            table: "menu_options");
        migrationBuilder.AddCheckConstraint(
            name: "ck_option_has_name",
            table: "menu_options",
            sql: "concat(name_zh, name_it, name_en, name_ne) ~ '[^[:space:]]'");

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
            name: "ck_category_has_name",
            table: "menu_categories");
        migrationBuilder.AddCheckConstraint(
            name: "ck_category_has_name",
            table: "menu_categories",
            sql: "concat(name_zh, name_it, name_en) ~ '[^[:space:]]'");

        migrationBuilder.DropCheckConstraint(
            name: "ck_item_has_name",
            table: "menu_items");
        migrationBuilder.AddCheckConstraint(
            name: "ck_item_has_name",
            table: "menu_items",
            sql: "concat(name_zh, name_it, name_en) ~ '[^[:space:]]'");

        migrationBuilder.DropColumn(name: "name_ne", table: "menu_categories");
        migrationBuilder.DropColumn(name: "name_ne", table: "menu_items");
        migrationBuilder.DropCheckConstraint(
            name: "ck_option_group_has_name",
            table: "menu_option_groups");
        migrationBuilder.AddCheckConstraint(
            name: "ck_option_group_has_name",
            table: "menu_option_groups",
            sql: "concat(name_zh, name_it, name_en) ~ '[^[:space:]]'");

        migrationBuilder.DropCheckConstraint(
            name: "ck_option_has_name",
            table: "menu_options");
        migrationBuilder.AddCheckConstraint(
            name: "ck_option_has_name",
            table: "menu_options",
            sql: "concat(name_zh, name_it, name_en) ~ '[^[:space:]]'");

        migrationBuilder.DropColumn(name: "name_ne", table: "menu_option_groups");
        migrationBuilder.DropColumn(name: "name_ne", table: "menu_options");
        migrationBuilder.DropColumn(name: "name_ne", table: "menu_categories");
        migrationBuilder.DropColumn(name: "name_ne", table: "menu_items");
        migrationBuilder.DropColumn(name: "description_ne", table: "menu_items");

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
