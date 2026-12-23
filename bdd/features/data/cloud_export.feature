@e2e @smoke
Feature: Cloud export
  Scenario: Enviar estatísticas da rodada expects Entrar when signed out
    Given I open Arjen application
    When I click Enviar estatísticas da rodada
    Then the Entrar form should be visible
