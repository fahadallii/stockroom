"""Database-independent checks for credentials and transaction boundaries."""

import pytest
from pydantic import ValidationError
from main import hash_password, verify_password, Line, Sale, Product


def test_password_hash_is_salted_and_verifies():
    first = hash_password("same-secure-password")
    second = hash_password("same-secure-password")
    assert first != second
    assert verify_password("same-secure-password", first)
    assert not verify_password("incorrect-password", first)
    assert "same-secure-password" not in first


@pytest.mark.parametrize("quantity", [0, -1, 1.5, True, 100001])
def test_unsafe_stock_quantities_rejected(quantity):
    with pytest.raises(ValidationError):
        Line(product_id=1, quantity=quantity)


def test_empty_sale_is_rejected():
    with pytest.raises(ValidationError):
        Sale(items=[])


def test_unsupported_payment_method_is_rejected():
    with pytest.raises(ValidationError):
        Sale(items=[Line(product_id=1, quantity=1)], payment="Unpaid")
