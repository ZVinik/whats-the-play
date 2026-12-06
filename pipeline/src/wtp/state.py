"""The shapes the Java helper's positions and views have (forge-helper/README.md, sections
Position, Export and View), so pyright can check the code that only reads them.

Adopted at read-only boundaries only: most pipeline code builds and edits these as plain dicts,
and typing those writes would need casts at every one. Everything is `total=False` because the
helper omits a field that is empty, false or 0."""

from typing import Literal, Required, TypedDict

Seat = Literal["expert", "opponent"]
Zone = Literal["hand", "battlefield", "graveyard", "exile", "library"]


class Card(TypedDict, total=False):
    """A card of a position, as sent to and exported by the helper."""

    id: Required[int]
    name: str
    tapped: bool
    sick: bool
    counters: dict[str, int]
    attached_to: int
    damage: int
    token: bool
    hidden: bool
    sampled: bool
    extra: str
    back_face: bool
    on_adventure: bool
    until_leaves: bool
    prepared: bool
    empower: str


class ViewCard(TypedDict, total=False):
    """A card of a view. Its `id` is Forge's; `until_leaves` is the host's id."""

    id: Required[int]
    name: str
    tapped: bool
    sick: bool
    counters: dict[str, int]
    attached_to: int
    damage: int
    power: int
    toughness: int
    token: bool
    hidden: bool
    sampled: bool
    keywords: list[str]
    abilities: list[str]
    until_leaves: int
    on_adventure: bool
    prepared: bool
    # The keys GameState keeps only in a card's `extra`.
    exiled_with: int
    face_down: bool
    chosen_type: str
    chosen_type2: str
    chosen_colors: list[str]
    named_cards: list[str]
    remembered: list[int | str]
    imprinted: list[int | str]
    chosen_cards: list[int | str]


class Player(TypedDict, total=False):
    life: int
    lands_played: int
    hand: list[Card]
    battlefield: list[Card]
    graveyard: list[Card]
    exile: list[Card]
    library: list[Card]
    hand_count: int
    library_count: int
    enduring_story: bool


class ViewPlayer(TypedDict, total=False):
    life: int
    lands_played: int
    hand: list[ViewCard]
    battlefield: list[ViewCard]
    graveyard: list[ViewCard]
    exile: list[ViewCard]
    library: list[ViewCard]
    hand_count: int
    library_count: int
    enduring_story: bool
    pool: list[str]
    command: list[dict]


class Position(TypedDict, total=False):
    turn: Required[int]
    expert: Required[Player]
    opponent: Required[Player]
    active: Seat
    phase: str


class View(TypedDict, total=False):
    turn: Required[int]
    expert: Required[ViewPlayer]
    opponent: Required[ViewPlayer]
    active: Seat
    phase: str
    stack: list[dict]
    combat: list[dict]
