@e2e @regression @skip
Feature: Tired and substitution
  # Source: docs/bddbooks-discovery.pdf - Player status transitions mapping
  Scenario: Mark in-field player tired and pick the replacement in queue order
    Given I have one in-field player and available bench queue
    When I mark player as tired and pick the first listed substitute
    Then player status should change and substitute should join team
