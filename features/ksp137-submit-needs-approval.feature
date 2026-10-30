Feature: no submit without a signed approval id

  Submit is reachable only from the apply CLI, and only with an approval id
  built from a signed manifest. No screen code in this slice.

  Scenario: no entry point reaches submit without an approval id
    Given every registered entry point
    When submit is asked with no approval id
    Then none of them can reach it

  Scenario: a signed fictional manifest opens only the apply CLI
    Given a signed manifest for "Example Widgets AB" and a test-only key
    When the approval id is built from that manifest
    Then only the apply CLI can reach submit
    And a tampered signature, an unknown pack id, or a changed pack hash is refused

  Scenario: a new screen cannot skip the registry
    Given every bin in the workspace crates and every auto-apply mjs script
    Then each one maps to a registered entry point
    And the entry-point match has no wildcard arm
    And an approval-id struct literal outside its module does not compile
