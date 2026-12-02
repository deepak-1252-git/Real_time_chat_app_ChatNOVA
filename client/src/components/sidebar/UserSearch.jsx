import { Search } from "lucide-react";
function UserSearch({ searchText, setSearchText, label = "Search people" }) {

    return (
        <div className="user-search">

            <span className="search-icon">
                <Search size={16} aria-hidden="true" />
            </span>

            <input
                type="text"
                aria-label={label}
                placeholder={label}
                value={searchText}
                onChange={(e) =>
                    setSearchText(e.target.value)
                }
            />

            {searchText && (
                <button
                    type="button"
                    onClick={() => setSearchText("")}
                    aria-label="Clear search" className="clear-search"
                >
                    ×
                </button>
            )}

        </div>
    );
}

export default UserSearch;