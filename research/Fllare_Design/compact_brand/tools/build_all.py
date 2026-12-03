"""Rebuild everything: concepts, the three developed systems, applications, board."""
import applications
import board
import develop

if __name__ == "__main__":
    develop.build_all()
    applications.build()
    board.build()
