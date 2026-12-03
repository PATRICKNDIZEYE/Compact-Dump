"""Reproducible one-command build for Compact v2 brandmark & presentation boards."""
import applications
import board
import develop

if __name__ == "__main__":
    develop.build_all()
    applications.build()
    board.build()
    print("Compact v2 build complete.")
