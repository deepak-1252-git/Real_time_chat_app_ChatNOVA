import { useEffect, useRef } from "react";
import { filterCSS, filterNames } from "./photoFilters";
import "../../styles/photo-filters.css";

export default function FilterStrip({ selected, sample, onSelect, disabled }) {
    const strip = useRef(null);
    useEffect(() => {
        const rail = strip.current;
        const match = rail.querySelector('[aria-pressed="true"]');
        if (match) rail.scrollLeft = match.offsetLeft - (rail.clientWidth - match.offsetWidth) / 2;
    }, [selected]);
    return <div className="filter-strip" ref={strip} role="toolbar" aria-label="Photo filters">
        {filterNames.map(name => <button type="button" key={name} aria-pressed={name === selected}
            disabled={disabled} onClick={() => onSelect(name)}>
            <span style={{ filter: filterCSS(name) }}>{sample && <img src={sample} alt=""/>}</span>{name}
        </button>)}
    </div>;
}
